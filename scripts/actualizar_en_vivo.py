"""
Mantiene al día la tabla `precios` MIENTRAS CADA MERCADO ESTÁ ABIERTO.
Se deja corriendo en una terminal (o como servicio / tarea al iniciar Windows).

Cada mercado se actualiza con su propia frecuencia y horario. El registro del
día (fecha_hora = AAAA-MM-DD 00:00:00) es la vela diaria "en curso":
  - apertura  : la real si la fuente la da; si no, la primera que se vio
  - máximo/mínimo/cierre : se van actualizando
Los scripts diarios (cargar_*.py) la reemplazan de noche con el valor oficial.

  Mercado   Fuente                                        Frecuencia   Horario
  nasdaq    API de NASDAQ (screener, 1 pedido para todo)  5 min        Lun-Vie 9:30-16:00 Nueva York, sin feriados
  etfs      Yahoo Finance (lo que no está en NASDAQ)      15 min       mismo horario que nasdaq
  byma      data912 (CEDEARs y bonos)                     5 min        Lun-Vie BYMA_APERTURA-BYMA_CIERRE, sin feriados
  cripto    Binance (vela del día UTC, de a 100 pares)    60 s         24/7

Al arrancar también completa la moneda de cotización que falte en instrumento_activos
(config/mysql-monedas-instrumentos.sql): USD para acciones de NASDAQ y ARS para CEDEARs y bonos.
Sin esa moneda, InversorAR no deja comprar el instrumento.

Requisitos:  pip install mysql-connector-python requests tzdata
             (opcional, para los ETFs que no publica NASDAQ: pip install yfinance pandas)
Conexión:    variables de entorno DB_HOST, DB_PORT, DB_USER, DB_PASSWORD y DB_NAME (por defecto: instrumentos).
             La contraseña nunca va en el código.
Uso:         python actualizar_en_vivo.py                     (todos los mercados)
             python actualizar_en_vivo.py --mercados=cripto,byma
             python actualizar_en_vivo.py --una-vez           (una pasada de cada mercado, sin mirar horario)
             python actualizar_en_vivo.py --probar            (muestra datos de cada fuente y sale; no usa la base)
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
from datetime import date, datetime, time as hora, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

try:
    import mysql.connector
except ImportError:  # --probar funciona sin el conector
    mysql = None

try:
    import pandas as pd
    import yfinance as yf
except ImportError:
    pd = yf = None

# ------------------------------------------------------------------ CONFIGURACIÓN
DB_CONFIG = dict(
    host=os.getenv("DB_HOST", "localhost"),
    port=int(os.getenv("DB_PORT", "3306")),
    user=os.getenv("DB_USER", "root"),
    password=os.getenv("DB_PASSWORD", ""),
    database=os.getenv("DB_NAME", "instrumentos"),
)

# Valores de instrumentos.tipo (coinciden con el enum TipoInstrumento de InversorAR)
TIPO_ACCION = "ACCION"       # todas las acciones del catálogo son de NASDAQ
TIPOS_BYMA = ("CEDEAR", "BONO")
TIPO_CRIPTO = "CRIPTO"

# Frecuencias (segundos)
CADA_NASDAQ = 300
CADA_ETFS = 900
CADA_BYMA = 300
CADA_CRIPTO = 60

# Horarios
TZ_NY = ZoneInfo("America/New_York")
TZ_BA = ZoneInfo("America/Argentina/Buenos_Aires")
NASDAQ_APERTURA, NASDAQ_CIERRE, NASDAQ_CIERRE_TEMPRANO = hora(9, 30), hora(16, 0), hora(13, 0)
# VERIFICÁ el horario vigente de BYMA: cambió en 2025 para alinearse con EE. UU.
BYMA_APERTURA, BYMA_CIERRE = hora(11, 0), hora(17, 0)
BYMA_GRACIA_MIN = 25      # los datos públicos de BYMA llegan con ~20 min de demora
NASDAQ_GRACIA_MIN = 5

# Feriados de BYMA: se piden a la API pública de ArgentinaDatos (incluye puentes turísticos).
# Si no responde, se usa esta lista. VERIFICÁ con el calendario bursátil de BYMA.
FERIADOS_API = "https://api.argentinadatos.com/v1/feriados/{anio}"
FERIADOS_BYMA_RESPALDO = {
    "2026-01-01", "2026-02-16", "2026-02-17", "2026-03-23", "2026-03-24", "2026-04-02", "2026-04-03",
    "2026-05-01", "2026-05-25", "2026-06-15", "2026-06-20", "2026-07-09", "2026-07-10", "2026-08-17",
    "2026-10-12", "2026-11-09", "2026-11-23", "2026-12-07", "2026-12-08", "2026-12-25",
    "2027-01-01", "2027-02-08", "2027-02-09", "2027-03-24", "2027-03-26", "2027-04-02", "2027-05-01",
    "2027-05-25", "2027-06-20", "2027-07-09", "2027-12-08", "2027-12-25",
}

NASDAQ_ACCIONES = "https://api.nasdaq.com/api/screener/stocks?tableonly=true&exchange=NASDAQ&download=true"
DATA912 = "https://data912.com"
PANELES_BYMA = ("arg_cedears", "arg_bonds")
BINANCE_HOSTS = ["https://api.binance.com", "https://data-api.binance.vision"]
BINANCE_LOTE = 100           # tradingDay acepta hasta 100 pares por pedido (peso máximo 200)
SQL_MONEDAS = Path(__file__).resolve().parent.parent / "config" / "mysql-monedas-instrumentos.sql"

# ------------------------------------------------------------------ UTILIDADES
SQL_COMPLETA = (
    "INSERT INTO precios "
    "(instrumento_id, fecha_hora, apertura, maximo, minimo, cierre, volumen) "
    "VALUES (%s,%s,%s,%s,%s,%s,%s) "
    "ON DUPLICATE KEY UPDATE apertura=VALUES(apertura), maximo=VALUES(maximo), "
    "minimo=VALUES(minimo), cierre=VALUES(cierre), volumen=VALUES(volumen)"
)
# Para fuentes que solo dan el último precio: conserva apertura, expande
# máximo/mínimo y actualiza el cierre. Volumen 0 = "no tengo dato, no tocar".
SQL_EN_CURSO = (
    "INSERT INTO precios "
    "(instrumento_id, fecha_hora, apertura, maximo, minimo, cierre, volumen) "
    "VALUES (%s,%s,%s,%s,%s,%s,%s) "
    "ON DUPLICATE KEY UPDATE maximo=GREATEST(maximo, VALUES(maximo)), "
    "minimo=LEAST(minimo, VALUES(minimo)), cierre=VALUES(cierre), "
    "volumen=IF(VALUES(volumen) > 0, VALUES(volumen), volumen)"
)


def log(msg):
    print(f"[{datetime.now():%Y-%m-%d %H:%M:%S}] {msg}", flush=True)


def num(x):
    """Número desde texto o número: acepta "$1,234.56", "12.5%" y vacíos (None)."""
    if isinstance(x, str):
        x = x.replace("$", "").replace(",", "").replace("%", "").strip()
        if x in ("", "NA", "N/A", "--"):
            return None
    try:
        v = None if x is None else float(x)
    except (TypeError, ValueError):
        return None
    return None if v is not None and v != v else v  # NaN -> None


CABECERAS = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}


def _pedir(url, timeout):
    # Se usa requests: la API de NASDAQ rechaza (403) los pedidos hechos con urllib.
    r = requests.get(url, headers=CABECERAS, timeout=timeout)
    if r.status_code >= 400:
        raise urllib.error.HTTPError(url, r.status_code, r.reason, r.headers, None)
    try:
        return r.json()
    except ValueError as e:
        raise json.JSONDecodeError(str(e), r.text[:200], 0)


def get_json(url, reintentos=2, timeout=30):
    for intento in range(1, reintentos + 1):
        try:
            return _pedir(url, timeout)
        except urllib.error.HTTPError as e:
            if e.code in (400, 404) or intento == reintentos:
                raise
            time.sleep(10 if e.code == 429 else 2)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, requests.RequestException):
            if intento == reintentos:
                raise
            time.sleep(2)


def instrumentos(cur, tipos):
    ph = ",".join(["%s"] * len(tipos))
    cur.execute(f"SELECT id, simbolo, tipo FROM instrumentos WHERE tipo IN ({ph})", tuple(tipos))
    return cur.fetchall()


def fecha_txt(d):
    return f"{d.isoformat()} 00:00:00"


# ------------------------------------------------------------------ FERIADOS
def _pascua(anio):
    """Domingo de Pascua (algoritmo anónimo gregoriano)."""
    a, b, c = anio % 19, anio // 100, anio % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    mes = (h + l - 7 * m + 114) // 31
    return date(anio, mes, (h + l - 7 * m + 114) % 31 + 1)


def _n_dia(anio, mes, dia_semana, n):
    """n-ésimo día de la semana del mes (n=-1: el último). Lunes = 0."""
    if n > 0:
        d = date(anio, mes, 1)
        d += timedelta((dia_semana - d.weekday()) % 7)
        return d + timedelta(weeks=n - 1)
    d = date(anio, mes + 1, 1) - timedelta(1) if mes < 12 else date(anio, 12, 31)
    return d - timedelta((d.weekday() - dia_semana) % 7)


def _observado(d):
    """Feriado fijo que cae en fin de semana: sábado -> viernes, domingo -> lunes (regla de NYSE/NASDAQ)."""
    return d - timedelta(1) if d.weekday() == 5 else d + timedelta(1) if d.weekday() == 6 else d


def feriados_nasdaq(anio):
    dias = {
        _n_dia(anio, 1, 0, 3),                     # Martin Luther King Jr. Day
        _n_dia(anio, 2, 0, 3),                     # Presidents' Day
        _pascua(anio) - timedelta(2),              # Viernes Santo
        _n_dia(anio, 5, 0, -1),                    # Memorial Day
        _observado(date(anio, 6, 19)),             # Juneteenth
        _observado(date(anio, 7, 4)),              # Independence Day
        _n_dia(anio, 9, 0, 1),                     # Labor Day
        _n_dia(anio, 11, 3, 4),                    # Thanksgiving
        _observado(date(anio, 12, 25)),            # Navidad
    }
    if date(anio, 1, 1).weekday() != 5:            # Año Nuevo en sábado no se recupera el viernes
        dias.add(_observado(date(anio, 1, 1)))
    return {d.isoformat() for d in dias}


def cierre_temprano_nasdaq(d):
    """Días en que NASDAQ cierra a las 13:00: 3/7, viernes después de Thanksgiving y 24/12 (si son hábiles)."""
    if d == _n_dia(d.year, 11, 3, 4) + timedelta(1):
        return True
    if (d.month, d.day) == (12, 24) and d.weekday() < 5:
        return True
    return (d.month, d.day) == (7, 3) and d.weekday() < 4


_feriados_ar = {}  # año -> set de fechas


def feriados_byma(anio):
    if anio not in _feriados_ar:
        try:
            lista = get_json(FERIADOS_API.format(anio=anio), reintentos=1, timeout=15)
            _feriados_ar[anio] = {f["fecha"] for f in lista if f.get("fecha")}
            log(f"feriados {anio}: {len(_feriados_ar[anio])} (ArgentinaDatos)")
        except Exception as e:
            _feriados_ar[anio] = {f for f in FERIADOS_BYMA_RESPALDO if f.startswith(str(anio))}
            log(f"feriados {anio}: la API no respondió ({e}); se usa la lista de respaldo")
    return _feriados_ar[anio]


# ------------------------------------------------------------------ HORARIOS
def _en_horario(local, apertura, cierre, gracia_min, feriados):
    if local.weekday() >= 5 or local.date().isoformat() in feriados:
        return False
    ini = datetime.combine(local.date(), apertura, tzinfo=local.tzinfo)
    fin = datetime.combine(local.date(), cierre, tzinfo=local.tzinfo) + timedelta(minutes=gracia_min)
    return ini <= local <= fin


def abierto_nasdaq(ahora):
    local = ahora.astimezone(TZ_NY)
    cierre = NASDAQ_CIERRE_TEMPRANO if cierre_temprano_nasdaq(local.date()) else NASDAQ_CIERRE
    return _en_horario(local, NASDAQ_APERTURA, cierre, NASDAQ_GRACIA_MIN, feriados_nasdaq(local.year))


def abierto_byma(ahora):
    local = ahora.astimezone(TZ_BA)
    return _en_horario(local, BYMA_APERTURA, BYMA_CIERRE, BYMA_GRACIA_MIN, feriados_byma(local.year))


def abierto_cripto(ahora):
    return True


def dia_habil_nasdaq(d):
    return d.weekday() < 5 and d.isoformat() not in feriados_nasdaq(d.year)


def dia_habil_byma(d):
    return d.weekday() < 5 and d.isoformat() not in feriados_byma(d.year)


# ------------------------------------------------------------------ NASDAQ (API de NASDAQ, un pedido)
def precios_nasdaq():
    """símbolo -> (último, variación, volumen) de todas las acciones de NASDAQ, en un solo pedido."""
    filas = (get_json(NASDAQ_ACCIONES, timeout=60).get("data") or {}).get("rows") or []
    salida = {}
    for r in filas:
        simbolo = str(r.get("symbol", "")).strip().upper()
        ultimo = num(r.get("lastsale"))
        if simbolo and ultimo and ultimo > 0:
            salida[simbolo] = (ultimo, num(r.get("netchange")), num(r.get("volume")) or 0)
    return salida


_sin_nasdaq = set()  # acciones que la API de NASDAQ no publica (ETFs, etc.): las toma el mercado "etfs"


def actualizar_nasdaq(cur, con):
    # También con --una-vez: en fin de semana o feriado la API devuelve el último cierre, y no debe
    # quedar una vela con la fecha de hoy.
    if not dia_habil_nasdaq(datetime.now(TZ_NY).date()):
        log("nasdaq: hoy no opera (fin de semana o feriado); no se escribe nada")
        return
    precios = precios_nasdaq()
    if not precios:
        log("nasdaq: la API no devolvió precios")
        return
    hoy = datetime.now(TZ_NY).date()
    filas, faltan = [], set()
    for iid, simbolo, _ in instrumentos(cur, [TIPO_ACCION]):
        p = precios.get(simbolo.upper())
        if not p:
            faltan.add(simbolo)
            continue
        ultimo, _, volumen = p
        # Solo hay último precio: la apertura es la primera que se ve en el día y se conserva.
        filas.append((iid, fecha_txt(hoy), ultimo, ultimo, ultimo, ultimo, volumen))
    _sin_nasdaq.clear()
    _sin_nasdaq.update(faltan)
    if filas:
        cur.executemany(SQL_EN_CURSO, filas)
        con.commit()
    log(f"nasdaq: {len(filas)} actualizados, {len(faltan)} no están en la API de NASDAQ (van por 'etfs')")


# ------------------------------------------------------------------ ETFs y resto de NASDAQ (Yahoo)
def actualizar_etfs(cur, con):
    if not dia_habil_nasdaq(datetime.now(TZ_NY).date()):
        log("etfs: hoy no opera (fin de semana o feriado); no se escribe nada")
        return
    if yf is None:
        log("etfs: falta instalar yfinance y pandas (pip install yfinance pandas); se omiten")
        return
    if not _sin_nasdaq:
        actualizar_nasdaq(cur, con)  # calcula qué acciones no publica NASDAQ
    mapa = {s: iid for iid, s, _ in instrumentos(cur, [TIPO_ACCION]) if s in _sin_nasdaq}
    if not mapa:
        return
    hoy = datetime.now(TZ_NY).date()
    tickers = list(mapa)
    filas, sin_velas = [], 0
    for i in range(0, len(tickers), 100):
        lote = tickers[i:i + 100]
        df = yf.download(lote, period="1d", interval="5m", group_by="ticker",
                         auto_adjust=False, progress=False, threads=True)
        for t in lote:
            try:
                sub = df[t] if isinstance(df.columns, pd.MultiIndex) else df
            except KeyError:
                sin_velas += 1
                continue
            sub = sub.dropna(subset=["Close"])
            if sub.empty:
                sin_velas += 1
                continue
            idx = sub.index
            sub.index = idx.tz_localize(TZ_NY) if idx.tz is None else idx.tz_convert(TZ_NY)
            sub = sub[[d == hoy for d in sub.index.date]]  # solo velas de HOY
            if sub.empty:
                sin_velas += 1
                continue
            filas.append((
                mapa[t], fecha_txt(hoy),
                num(sub["Open"].iloc[0]), num(sub["High"].max()),
                num(sub["Low"].min()), num(sub["Close"].iloc[-1]),
                num(sub["Volume"].fillna(0).sum()) or 0))
        time.sleep(2)  # pausa entre lotes para que Yahoo no corte con 429
    if filas:
        cur.executemany(SQL_COMPLETA, filas)
        con.commit()
    log(f"etfs: {len(filas)} actualizados, {sin_velas} sin velas hoy")


# ------------------------------------------------------------------ BYMA (data912)
def actualizar_byma(cur, con):
    if not dia_habil_byma(datetime.now(TZ_BA).date()):
        log("byma: hoy no opera (fin de semana o feriado); no se escribe nada")
        return
    cotiz = {}
    for panel in PANELES_BYMA:
        try:
            lista = get_json(f"{DATA912}/live/{panel}")
        except Exception as e:
            log(f"byma: no pude leer {panel}: {e}")
            continue
        if isinstance(lista, list):
            for it in lista:
                if isinstance(it, dict) and it.get("symbol"):
                    cotiz[str(it["symbol"]).strip().upper()] = it
    if not cotiz:
        return
    hoy = datetime.now(TZ_BA).date()
    filas = []
    for iid, simbolo, tipo in instrumentos(cur, TIPOS_BYMA):
        it = cotiz.get(simbolo.upper())
        p = num(it.get("c")) if it else None
        if p is None or p <= 0:
            continue
        # volumen=0: el volumen en vivo no se guarda; lo completa el script diario
        filas.append((iid, fecha_txt(hoy), p, p, p, p, 0))
    if filas:
        cur.executemany(SQL_EN_CURSO, filas)
        con.commit()
    log(f"byma: {len(filas)} actualizados")


# ------------------------------------------------------------------ CRIPTO (Binance, de a 100 pares)
_host_ok = [0]               # índice del host de Binance que funciona
_validos = {"hasta": 0.0, "simbolos": set()}


def _binance(ruta):
    ultimo = None
    for k in range(len(BINANCE_HOSTS)):
        h = (_host_ok[0] + k) % len(BINANCE_HOSTS)
        try:
            data = get_json(f"{BINANCE_HOSTS[h]}{ruta}", reintentos=1, timeout=20)
            _host_ok[0] = h
            return data
        except urllib.error.HTTPError as e:
            if e.code == 400:
                raise
            ultimo = e
        except Exception as e:
            ultimo = e
    raise ultimo


def pares_binance():
    """Pares que Binance tiene en operación (se refresca cada hora). Un par inválido hace fallar todo el lote."""
    if time.time() > _validos["hasta"]:
        info = _binance("/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING")
        _validos["simbolos"] = {s["symbol"] for s in info.get("symbols", [])}
        _validos["hasta"] = time.time() + 3600
    return _validos["simbolos"]


def velas_del_dia(simbolos):
    """Vela del día (UTC) de cada par: un pedido cada 100 pares en lugar de uno por par."""
    salida = []
    for i in range(0, len(simbolos), BINANCE_LOTE):
        lote = simbolos[i:i + BINANCE_LOTE]
        # ensure_ascii=False: hay pares con caracteres chinos; escapados como \uXXXX, Binance rechaza el lote entero.
        lista = urllib.parse.quote(json.dumps(lote, separators=(",", ":"), ensure_ascii=False))
        salida += _binance(f"/api/v3/ticker/tradingDay?symbols={lista}&type=FULL")
    return salida


def actualizar_cripto(cur, con):
    ids = {}
    for iid, simbolo, _ in instrumentos(cur, [TIPO_CRIPTO]):
        ids[simbolo.upper()] = iid
    validos = pares_binance()
    pedir = sorted(s for s in ids if s in validos)
    filas = []
    sin_operar = 0
    for v in velas_del_dia(pedir):
        ultimo = num(v["lastPrice"])
        if not ultimo or ultimo <= 0 or not num(v["openPrice"]):  # par sin operaciones hoy: precio 0
            sin_operar += 1
            continue
        dia = datetime.fromtimestamp(v["openTime"] / 1000, timezone.utc).date()
        filas.append((ids[v["symbol"]], fecha_txt(dia), num(v["openPrice"]), num(v["highPrice"]),
                      num(v["lowPrice"]), ultimo, num(v["volume"]) or 0))
    if filas:
        cur.executemany(SQL_COMPLETA, filas)
        con.commit()
    log(f"cripto: {len(filas)} actualizados, {sin_operar} sin operaciones hoy, {len(ids) - len(pedir)} pares que Binance no opera")


# ------------------------------------------------------------------ MONEDA DE COTIZACIÓN
def asegurar_monedas(cur, con):
    """Ejecuta config/mysql-monedas-instrumentos.sql (solo agrega lo que falta)."""
    if not SQL_MONEDAS.exists():
        log(f"monedas: no encontré {SQL_MONEDAS}; se omite")
        return
    texto = "\n".join(l for l in SQL_MONEDAS.read_text(encoding="utf-8").splitlines() if not l.strip().startswith("--"))
    for sentencia in (s.strip() for s in texto.split(";")):
        if not sentencia:
            continue
        cur.execute(sentencia)
        if cur.with_rows:
            pendientes = cur.fetchall()
            if pendientes:
                log("monedas: instrumentos sin moneda de cotización por tipo: " + ", ".join(f"{t}={n}" for t, n in pendientes))
    con.commit()
    log("monedas: USD para acciones y ARS para CEDEARs y bonos (completado lo que faltaba)")


# ------------------------------------------------------------------ PRUEBA DE FUENTES
def probar():
    """Consulta cada fuente y muestra un ejemplo, sin usar la base."""
    try:
        p = precios_nasdaq()
        print(f"\n[NASDAQ] {len(p)} acciones. Ejemplo AAPL:", p.get("AAPL"))
    except Exception as e:
        print("\n[NASDAQ] error:", e)
    for panel in PANELES_BYMA:
        try:
            lista = get_json(f"{DATA912}/live/{panel}")
            print(f"\n[data912 {panel}] {len(lista)} items. Ejemplo:", json.dumps(lista[0], ensure_ascii=False))
        except Exception as e:
            print(f"\n[data912 {panel}] error: {e}")
    try:
        validos = pares_binance()
        print(f"\n[Binance] {len(validos)} pares en operación. BTCUSDT y ETHUSDT:")
        for v in velas_del_dia(["BTCUSDT", "ETHUSDT"]):
            print("  ", v["symbol"], v["openPrice"], v["highPrice"], v["lowPrice"], v["lastPrice"], v["volume"])
    except Exception as e:
        print("\n[Binance] error:", e)
    hoy = date.today()
    print(f"\n[Feriados] NASDAQ {hoy.year}:", sorted(feriados_nasdaq(hoy.year)))
    print(f"[Feriados] BYMA {hoy.year}:", sorted(feriados_byma(hoy.year)))
    ahora = datetime.now(timezone.utc)
    print(f"[Horario ahora] nasdaq={abierto_nasdaq(ahora)} byma={abierto_byma(ahora)} cripto=True")


# ------------------------------------------------------------------ PROGRAMADOR
MERCADOS = {
    "nasdaq": dict(cada=CADA_NASDAQ, abierto=abierto_nasdaq, fn=actualizar_nasdaq),
    "etfs": dict(cada=CADA_ETFS, abierto=abierto_nasdaq, fn=actualizar_etfs),
    "byma": dict(cada=CADA_BYMA, abierto=abierto_byma, fn=actualizar_byma),
    "cripto": dict(cada=CADA_CRIPTO, abierto=abierto_cripto, fn=actualizar_cripto),
}


def conectar():
    if mysql is None:
        sys.exit("Falta el conector de MySQL: pip install mysql-connector-python")
    return mysql.connector.connect(**DB_CONFIG)


def ejecutar(nombre):
    con = None
    try:
        con = conectar()
        cur = con.cursor()
        MERCADOS[nombre]["fn"](cur, con)
        cur.close()
    except Exception as e:  # un error no debe detener el programa
        log(f"{nombre}: ERROR {type(e).__name__}: {e}")
    finally:
        if con is not None and con.is_connected():
            con.close()


def preparar_base():
    con = conectar()
    cur = con.cursor()
    cur.execute(
        "SELECT COUNT(*) FROM information_schema.statistics "
        "WHERE table_schema = DATABASE() AND table_name = 'precios' "
        "AND index_name IN ('uq_precios_instr_fecha', 'uk_precio_instrumento_fecha')")
    if cur.fetchone()[0] == 0:
        cur.execute("ALTER TABLE precios ADD UNIQUE KEY uq_precios_instr_fecha (instrumento_id, fecha_hora)")
        con.commit()
    asegurar_monedas(cur, con)
    cur.close()
    con.close()


def main():
    if "--probar" in sys.argv:
        probar()
        return
    elegidos = list(MERCADOS)
    for a in sys.argv[1:]:
        if a.startswith("--mercados="):
            elegidos = [m.strip() for m in a.split("=", 1)[1].split(",") if m.strip()]
    desconocidos = [m for m in elegidos if m not in MERCADOS]
    if desconocidos:
        sys.exit(f"Mercados desconocidos: {desconocidos}. Opciones: {list(MERCADOS)}")

    preparar_base()
    if "--una-vez" in sys.argv:
        for n in elegidos:
            ejecutar(n)
        return

    log(f"Iniciado. Mercados: {', '.join(elegidos)}. Ctrl+C para detener.")
    proxima = {n: 0.0 for n in elegidos}
    abierto_antes = {n: False for n in elegidos}
    try:
        while True:
            ahora = datetime.now(timezone.utc)
            for n in elegidos:
                m = MERCADOS[n]
                abierto = m["abierto"](ahora)
                if abierto != abierto_antes[n]:
                    log(f"{n}: mercado {'ABIERTO' if abierto else 'CERRADO'}")
                    abierto_antes[n] = abierto
                    if abierto:
                        proxima[n] = 0.0
                if abierto and time.time() >= proxima[n]:
                    ejecutar(n)
                    proxima[n] = time.time() + m["cada"]
            time.sleep(5)
    except KeyboardInterrupt:
        log("Detenido por el usuario.")


if __name__ == "__main__":
    main()
