#!/bin/bash
# Add the dedicated hostname alongside the existing DB Arena listener on 8443.
set -euo pipefail
domain=db.8gen.team
root=/var/www/db-arena-acme
source_conf=/etc/nginx/conf.d/db-arena-https.conf
target=/etc/nginx/conf.d/db-arena-public.conf
challenge=.well-known/acme-challenge
[[ -s $source_conf && ! -e $target ]] || { echo "Check the existing DB Arena listeners"; exit 1; }
grep -q 'listen 8443 ssl;' "$source_conf"
grep -q 'proxy_pass http://127.0.0.1:8175;' "$source_conf"
install -d -m 755 "$root/$challenge"
scratch=$(mktemp -d)
probe=arena-$(openssl rand -hex 12)
trap 'rm -f "$root/$challenge/$probe"; rm -rf "$scratch"' EXIT
write_config() {
    local config=$1
    install -m 644 "$config" "$target.new"
    mv "$target.new" "$target"
    if ! nginx -t || ! systemctl reload nginx; then
        if [[ -f $scratch/previous ]]; then
            install -m 644 "$scratch/previous" "$target"
        else
            rm -f "$target"
        fi
        nginx -t && systemctl reload nginx
        exit 1
    fi
    cp "$config" "$scratch/previous"
}
cat > "$scratch/initial" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $domain;
    location ^~ /$challenge/ { root $root; }
    location / { return 503; }
}
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $domain;
    ssl_reject_handshake on;
}
EOF
# Reuse the rate-limit zones from the original listener without redefining them.
sed -n '1,/^}$/p' "$scratch/initial" | sed 's|return 503;|return 308 https://db.8gen.team$request_uri;|' > "$scratch/ready"
sed -n '/^server {$/,$p' "$source_conf" | sed -e 's/8443 ssl/443 ssl/g' -e "s/fizma[.]8gen[.]team/$domain/g" >> "$scratch/ready"
grep -q "live/$domain/fullchain.pem" "$scratch/ready"
grep -q 'proxy_pass http://127.0.0.1:8175;' "$scratch/ready"
write_config "$scratch/initial"
sleep 1
token=$(openssl rand -hex 20)
echo "$token" > "$root/$challenge/$probe"
chmod 644 "$root/$challenge/$probe"
url=http://$domain/$challenge/$probe
[[ $(curl --retry 4 --retry-delay 1 --retry-all-errors -fsS --noproxy '*' --resolve "$domain:80:127.0.0.1" --max-time 5 "$url") == "$token" ]]
echo "Waiting for $domain to reach this VPS"
until [[ $(curl -fs --max-time 10 "$url?check=$SECONDS" || true) == "$token" ]]; do
    if (( SECONDS >= 86400 )); then
        echo "Domain still points elsewhere after 24 hours"
        rm -f "$target"
        nginx -t && systemctl reload nginx
        exit 1
    fi
    sleep 45
done
certbot certonly --webroot -w "$root" --non-interactive --keep-until-expiring \
    --cert-name "$domain" -d "$domain" --deploy-hook 'nginx -t && systemctl reload nginx'
write_config "$scratch/ready"
curl --retry 4 --retry-delay 1 --retry-all-errors -fsS --noproxy '*' --resolve "$domain:443:127.0.0.1" --max-time 10 "https://$domain/api/status" | grep -q '"app":"db-arena"'
echo "DB Arena ready on https://$domain/"
