-- Only a private Unix socket is mounted into the lab. No TCP listener.
CREATE USER 'student'@'localhost';
GRANT CREATE TEMPORARY TABLES ON db_arena.* TO 'student'@'localhost';
