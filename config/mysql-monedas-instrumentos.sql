-- Moneda de cotización de los instrumentos que no la tienen. Sin ella, la app no deja comprarlos
-- ("El instrumento no tiene precio o moneda de cotización").
--   ACCION (NASDAQ)          -> USD
--   CEDEAR y BONO (BYMA)     -> ARS
--   Pares cripto que cotizan en una moneda tradicional (BTCARS, BTCTRY, ETHBRL, BTCUSD, ...) y no tienen
--   vínculos -> BASE + COTIZACION, para poder comprarlos y para que la app convierta esa moneda a USD
--   saltando por el catálogo (por ejemplo, TRY -> USDT con el par USDTTRY).
-- Se puede ejecutar varias veces: solo agrega lo que falta. Lo corre también scripts/actualizar_en_vivo.py al arrancar.

-- Monedas tradicionales en las que cotizan instrumentos del catálogo.
INSERT INTO activos (simbolo, nombre, tipo)
SELECT m.simbolo, m.nombre, 'MONEDA'
FROM (SELECT 'USD' AS simbolo, 'Dólar estadounidense' AS nombre UNION ALL SELECT 'ARS', 'Peso argentino'
      UNION ALL SELECT 'TRY', 'Lira turca' UNION ALL SELECT 'BRL', 'Real brasileño' UNION ALL SELECT 'MXN', 'Peso mexicano'
      UNION ALL SELECT 'COP', 'Peso colombiano' UNION ALL SELECT 'EUR', 'Euro' UNION ALL SELECT 'JPY', 'Yen japonés'
      UNION ALL SELECT 'IDR', 'Rupia indonesia' UNION ALL SELECT 'THB', 'Baht tailandés' UNION ALL SELECT 'AED', 'Dírham de EAU'
      UNION ALL SELECT 'KZT', 'Tenge kazajo' UNION ALL SELECT 'UAH', 'Grivna ucraniana' UNION ALL SELECT 'ZAR', 'Rand sudafricano'
      UNION ALL SELECT 'PLN', 'Esloti polaco' UNION ALL SELECT 'RON', 'Leu rumano' UNION ALL SELECT 'CZK', 'Corona checa') m
WHERE NOT EXISTS (SELECT 1 FROM activos a WHERE a.simbolo = m.simbolo);

-- Acciones de NASDAQ en USD; CEDEARs y bonos de BYMA en ARS.
INSERT INTO instrumento_activos (instrumento_id, activo_id, rol)
SELECT i.id, a.id, 'COTIZACION'
FROM instrumentos i
JOIN activos a ON a.simbolo = CASE WHEN i.tipo = 'ACCION' THEN 'USD' ELSE 'ARS' END
WHERE i.tipo IN ('ACCION', 'CEDEAR', 'BONO')
  AND NOT EXISTS (SELECT 1 FROM instrumento_activos x WHERE x.instrumento_id = i.id AND x.rol = 'COTIZACION');

-- Pares cripto sin vínculos que terminan en una de esas monedas y cuyo activo base existe (BTCTRY -> BTC + TRY).
INSERT INTO instrumento_activos (instrumento_id, activo_id, rol)
SELECT i.id, q.id, 'COTIZACION'
FROM instrumentos i
JOIN activos q ON q.simbolo IN ('USD','ARS','TRY','BRL','MXN','COP','EUR','JPY','IDR','THB','AED','KZT','UAH','ZAR','PLN','RON','CZK')
              AND CHAR_LENGTH(i.simbolo) > CHAR_LENGTH(q.simbolo)
              AND RIGHT(i.simbolo, CHAR_LENGTH(q.simbolo)) = q.simbolo
JOIN activos base ON base.simbolo = LEFT(i.simbolo, CHAR_LENGTH(i.simbolo) - CHAR_LENGTH(q.simbolo))
WHERE i.tipo = 'CRIPTO'
  AND NOT EXISTS (SELECT 1 FROM instrumento_activos x WHERE x.instrumento_id = i.id AND x.rol = 'COTIZACION');

INSERT INTO instrumento_activos (instrumento_id, activo_id, rol)
SELECT i.id, base.id, 'BASE'
FROM instrumentos i
JOIN instrumento_activos c ON c.instrumento_id = i.id AND c.rol = 'COTIZACION'
JOIN activos q ON q.id = c.activo_id
              AND q.simbolo IN ('USD','ARS','TRY','BRL','MXN','COP','EUR','JPY','IDR','THB','AED','KZT','UAH','ZAR','PLN','RON','CZK')
JOIN activos base ON base.simbolo = LEFT(i.simbolo, CHAR_LENGTH(i.simbolo) - CHAR_LENGTH(q.simbolo))
WHERE i.tipo = 'CRIPTO' AND RIGHT(i.simbolo, CHAR_LENGTH(q.simbolo)) = q.simbolo
  AND NOT EXISTS (SELECT 1 FROM instrumento_activos x WHERE x.instrumento_id = i.id AND x.rol = 'BASE');

-- Control: instrumentos que siguen sin moneda de cotización, por tipo. ACCION, CEDEAR y BONO deberían dar 0.
SELECT i.tipo, COUNT(*) AS sin_moneda
FROM instrumentos i
WHERE NOT EXISTS (SELECT 1 FROM instrumento_activos x WHERE x.instrumento_id = i.id AND x.rol = 'COTIZACION')
GROUP BY i.tipo;
