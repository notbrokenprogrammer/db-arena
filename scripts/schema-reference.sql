-- DB Arena / PostgreSQL 15+
-- Справочный пример для пустой учебной базы. Требуется право CREATE.
-- Один запуск приложения создаёт только одну из таблиц в схеме lab_<uuid>.
-- Здесь все шесть собраны рядом для сравнения. Внешних ключей нет.
-- Выполняйте файл целиком. ROLLBACK в конце удалит все объекты примера.

BEGIN;
CREATE SCHEMA lab_reference;
SET LOCAL search_path TO lab_reference;

-- 1. Последний слот. В начале список пуст, первичного ключа нет.
CREATE TABLE bookings (
    slot_id int NOT NULL,
    team text NOT NULL
);
-- По умолчанию повторения допустимы. Для другой стратегии раскомментируйте
-- ровно одну строку ниже. Уникальность пары допускает (7, 'A') и (7, 'B').
-- ALTER TABLE bookings ADD UNIQUE (slot_id, team);
-- ALTER TABLE bookings ADD UNIQUE (slot_id);

-- 2. Пропавший балл
CREATE TABLE score (
    id int PRIMARY KEY,
    points int
);
INSERT INTO score VALUES (1, 10);

-- 3. Встречные переводы
CREATE TABLE accounts (
    account_id int PRIMARY KEY,
    balance int
);
INSERT INTO accounts VALUES (1, 100), (2, 100);

-- 4. Плавающая цена
CREATE TABLE tickets (
    ticket int PRIMARY KEY,
    price int
);
INSERT INTO tickets VALUES (7, 900);

-- 5. Лишняя заявка
CREATE TABLE requests (
    id int PRIMARY KEY,
    status text
);
INSERT INTO requests VALUES (1, 'open'), (2, 'open');

-- 6. Пустая смена
CREATE TABLE shift (
    doctor text PRIMARY KEY,
    on_call boolean
);
INSERT INTO shift VALUES ('A', true), ('B', true);

-- Структура таблиц до завершения примера
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'lab_reference'
ORDER BY table_name, ordinal_position;

ROLLBACK;
