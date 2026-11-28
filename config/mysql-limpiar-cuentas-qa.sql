-- Borra SOLO las cuentas de prueba que crean scripts/pruebas-seguridad.mjs y la prueba de carga
-- (email qa-...@inversorar.test) y todo lo que cuelga de ellas. No toca ninguna otra cuenta.
-- Ejecutar en MySQL Workbench sobre la base de la app (instrumentos). Los SELECT de antes y después
-- muestran los conteos: lo único que tiene que bajar es lo de las cuentas QA.

SELECT (SELECT COUNT(*) FROM usuarios) AS usuarios, (SELECT COUNT(*) FROM usuarios WHERE email LIKE 'qa-%@inversorar.test') AS usuarios_qa,
       (SELECT COUNT(*) FROM ordenes) AS ordenes, (SELECT COUNT(*) FROM operaciones) AS operaciones, (SELECT COUNT(*) FROM portfolios) AS portfolios;

START TRANSACTION;
CREATE TEMPORARY TABLE qa_usuarios AS SELECT id, email FROM usuarios WHERE email LIKE 'qa-%@inversorar.test';
CREATE TEMPORARY TABLE qa_portfolios AS
    SELECT id FROM portfolios WHERE usuario_id IN (SELECT id FROM qa_usuarios) OR propietario IN (SELECT email FROM qa_usuarios);

DELETE FROM operaciones WHERE portfolio_id IN (SELECT id FROM qa_portfolios);
DELETE FROM ordenes WHERE usuario_id IN (SELECT id FROM qa_usuarios);            -- orden_detalles se borra en cascada
DELETE FROM portfolios WHERE id IN (SELECT id FROM qa_portfolios);
DELETE FROM password_reset_tokens WHERE usuario_id IN (SELECT id FROM qa_usuarios);
DELETE FROM usuarios WHERE id IN (SELECT id FROM qa_usuarios);
COMMIT;

DROP TEMPORARY TABLE qa_portfolios;
DROP TEMPORARY TABLE qa_usuarios;

SELECT (SELECT COUNT(*) FROM usuarios) AS usuarios, (SELECT COUNT(*) FROM usuarios WHERE email LIKE 'qa-%@inversorar.test') AS usuarios_qa,
       (SELECT COUNT(*) FROM ordenes) AS ordenes, (SELECT COUNT(*) FROM operaciones) AS operaciones, (SELECT COUNT(*) FROM portfolios) AS portfolios;
