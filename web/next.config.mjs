export default {
  webpack(config) {
    config.cache = false;
    return config;
  },
  output: "export",
  devIndicators: false,
  images: { unoptimized: true },
  experimental: { cpus: 1 },
};
