-- Borra SOLO las cuentas de prueba que crean scripts/pruebas-seguridad.mjs y la prueba de carga
-- (email qa-...@inversorar.test) y todo lo que cuelga de ellas. No toca ninguna otra cuenta.
-- Ejecutar en MySQL Workbench sobre la base de la app (instrumentos). Los SELECT de antes y después
-- muestran los conteos: lo único que tiene que bajar es lo de las cuentas QA.

SELECT (SELECT COUNT(*) FROM usuarios) AS usuarios, (SELECT COUNT(*) FROM usuarios WHERE email LIKE 'qa-%@inversorar.test') AS usuarios_qa,
       (SELECT COUNT(*) FROM ordenes) AS ordenes, (SELECT COUNT(*) FROM operaciones) AS operaciones, (SELECT COUNT(*) FROM portfolios) AS portfolios;

-- Por si una ejecución anterior se cortó a mitad de camino en esta misma conexión.
ROLLBACK;
DROP TEMPORARY TABLE IF EXISTS qa_portfolios, qa_usuarios;
-- El "Safe Updates" de Workbench rechaza DELETE con subconsultas (error 1175). Solo afecta a esta conexión.
SET SQL_SAFE_UPDATES = 0;

START TRANSACTION;
CREATE TEMPORARY TABLE qa_usuarios AS SELECT id, email FROM usuarios WHERE email LIKE 'qa-%@inversorar.test';
-- Un solo uso de qa_usuarios por consulta: MySQL no deja abrir dos veces una tabla temporal (error 1137).
CREATE TEMPORARY TABLE qa_portfolios AS
    SELECT DISTINCT p.id FROM portfolios p JOIN qa_usuarios u ON p.usuario_id = u.id OR p.propietario = u.email;

DELETE FROM operaciones WHERE portfolio_id IN (SELECT id FROM qa_portfolios);
DELETE FROM ordenes WHERE usuario_id IN (SELECT id FROM qa_usuarios);            -- orden_detalles se borra en cascada
DELETE FROM portfolios WHERE id IN (SELECT id FROM qa_portfolios);
-- password_reset_tokens no se toca: no está en el esquema MySQL del equipo y no tiene FK a usuarios.
DELETE FROM usuarios WHERE id IN (SELECT id FROM qa_usuarios);
COMMIT;

DROP TEMPORARY TABLE qa_portfolios;
DROP TEMPORARY TABLE qa_usuarios;
SET SQL_SAFE_UPDATES = 1;

SELECT (SELECT COUNT(*) FROM usuarios) AS usuarios, (SELECT COUNT(*) FROM usuarios WHERE email LIKE 'qa-%@inversorar.test') AS usuarios_qa,
       (SELECT COUNT(*) FROM ordenes) AS ordenes, (SELECT COUNT(*) FROM operaciones) AS operaciones, (SELECT COUNT(*) FROM portfolios) AS portfolios;
