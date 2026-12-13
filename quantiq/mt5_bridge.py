"""
Quantiq - Native MetaTrader 5 High-Speed Direct Bridge Server
Connects directly to the user's running MetaTrader 5 terminal (terminal64.exe)
Bypasses third-party cloud paywalls and provides zero-latency, 100% free, real-time account sync and trade execution.
"""

import sys
import json
import re
import time
from http.server import HTTPServer, BaseHTTPRequestHandler
from socketserver import ThreadingMixIn
import urllib.parse
import urllib.request
import MetaTrader5 as mt5

PORT = 8000
_CALENDAR_CACHE = {"ts": 0.0, "data": None}
_US10Y_CACHE = {"ts": 0.0, "data": None}

def resolve_server_candidates(server_str: str) -> list:
    """Intelligently resolves broker server aliases and auto-fixes typos like Trail -> Trial
    and maps regional entities like ExnessKE-Trial10 -> Exness-MT5Trial10"""
    s = str(server_str).strip()
    candidates = [s]
    
    # Auto-correct Trail -> Trial
    corrected = re.sub(r'(?i)trail', 'Trial', s)
    if corrected not in candidates:
        candidates.append(corrected)
        
    # Check for Exness regional patterns like ExnessKE-Trial10, ExnessKE-Real10, Exness-Trial10, etc.
    for item in list(candidates):
        m = re.match(r'^Exness(?:[A-Z]{2,3})?-?(?:MT5)?(Trial|Real)(\d+)$', item, re.IGNORECASE)
        if m:
            kind = m.group(1).capitalize()
            num = m.group(2)
            c1 = f"Exness-MT5{kind}{num}"
            c2 = f"Exness-{kind}{num}"
            if c1 not in candidates: candidates.append(c1)
            if c2 not in candidates: candidates.append(c2)
            
    return candidates

SYMBOL_ALIASES = {
    "GOLD": ["XAUUSD"],
    "SILVER": ["XAGUSD"],
    "NAS100": ["USTEC", "US100", "NDX100"],
    "US100": ["USTEC", "NAS100"],
    "SPX500": ["US500", "SP500"],
    "GER40": ["DE30", "DE40", "GER30"],
    "DE40": ["DE30", "GER40"],
    "WTI": ["USOIL"],
    "BRENT": ["UKOIL"],
}

BROKER_SUFFIXES = ["", "z", "m", "c", "r", "p", "e", ".", "_i", ".z", ".m", ".r", ".raw", ".pro", "pro", "raw"]


def _strip_known_suffix(sym: str) -> str:
    """Recover base symbol from broker-suffixed symbols like XAUUSDz, XAUUSDm, US30z."""
    s = sym.strip().replace("/", "")
    # Exact lowercase broker suffix (e.g. XAUUSDz, US30z, USOILm, EURUSDc)
    m = re.match(r'^([A-Z0-9]{4,7})(?:[zmcrpe]|\.(?:z|m|r|raw|pro)?|_i|pro|raw)$', s)
    if m:
        return m.group(1)
    # Uppercased 7-char FX/metal/crypto with trailing single-letter suffix (e.g. XAUUSDZ -> XAUUSD)
    u = s.upper()
    if len(u) == 7 and u[-1] in ('Z', 'M', 'C', 'R', 'P', 'E'):
        return u[:6]
    return u


def _select_and_warm_symbol(sym_name: str, info) -> str:
    if not info.visible:
        mt5.symbol_select(sym_name, True)
        # Allow MT5 a brief moment to populate the first live tick for newly selected symbols
        for _ in range(4):
            tick = mt5.symbol_info_tick(sym_name)
            if tick and (tick.bid > 0 or tick.ask > 0):
                break
            time.sleep(0.06)
    return sym_name


def get_symbol_name(clean_symbol: str) -> str:
    """Finds matching broker symbol name (Standard m, Zero z, Cent c, Raw r, etc.) and selects it in MarketWatch."""
    raw = str(clean_symbol or "XAUUSD").strip().replace("/", "")
    # 1. If the exact raw symbol already exists and is tradeable on this account, use it immediately
    exact = mt5.symbol_info(raw)
    if exact is not None and exact.trade_mode != mt5.SYMBOL_TRADE_MODE_DISABLED:
        return _select_and_warm_symbol(raw, exact)

    base = _strip_known_suffix(raw)
    bases = [base] + SYMBOL_ALIASES.get(base, [])

    # 2. Try prioritized standard broker suffixes (including Exness Zero 'z', Standard 'm', Cent 'c', etc.)
    fallback_disabled = None
    for b in bases:
        for suf in BROKER_SUFFIXES:
            cand = f"{b}{suf}"
            info = mt5.symbol_info(cand)
            if info is not None:
                if info.trade_mode != mt5.SYMBOL_TRADE_MODE_DISABLED:
                    return _select_and_warm_symbol(cand, info)
                if fallback_disabled is None:
                    fallback_disabled = (cand, info)

    # 3. Dynamic broker discovery via mt5.symbols_get for uncommon suffixes
    for b in bases:
        matches = mt5.symbols_get(f"{b}*") or []
        valid = []
        for s in matches:
            name_up = s.name.upper()
            if not name_up.startswith(b):
                continue
            rest = name_up[len(b):]
            # Skip derivative/scaled variants like _X10, _X100, 247 unless nothing else exists
            is_variant = ('_X' in rest) or ('247' in rest) or rest.startswith('T')
            is_tradeable = s.trade_mode != mt5.SYMBOL_TRADE_MODE_DISABLED
            valid.append((0 if is_tradeable else 1, 1 if is_variant else 0, len(s.name), s.name, s))
        if valid:
            valid.sort(key=lambda item: (item[0], item[1], item[2]))
            _, _, _, best_name, best_info = valid[0]
            return _select_and_warm_symbol(best_name, best_info)

    if fallback_disabled is not None:
        return _select_and_warm_symbol(fallback_disabled[0], fallback_disabled[1])

    return base

class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True

class MT5BridgeHandler(BaseHTTPRequestHandler):
    def _set_headers(self, status=200):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, auth-token, Authorization')
        self.end_headers()

    def do_OPTIONS(self):
        self._set_headers(204)

    def do_GET(self):
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path

        term = None
        try:
            term = mt5.terminal_info()
            if term is None:
                mt5.initialize(timeout=1000)
                term = mt5.terminal_info()
        except Exception:
            pass

        if path in ('/', '/health'):
            term = mt5.terminal_info()
            acc = mt5.account_info()
            data = {
                "status": "online",
                "connected": term.connected if term else False,
                "terminal": term._asdict() if term else None,
                "account_login": acc.login if acc else None,
                "server": acc.server if acc else None
            }
            self._set_headers(200)
            self.wfile.write(json.dumps(data).encode('utf-8'))
            return

        elif path in ('/calendar', '/api/forexfactory', '/events'):
            now_ts = time.time()
            if _CALENDAR_CACHE["data"] is not None and (now_ts - _CALENDAR_CACHE["ts"]) < 60:
                self._set_headers(200)
                self.wfile.write(_CALENDAR_CACHE["data"])
                return
            try:
                req = urllib.request.Request(
                    "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
                    headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
                )
                with urllib.request.urlopen(req, timeout=4) as response:
                    raw = response.read()
                    _CALENDAR_CACHE["ts"] = now_ts
                    _CALENDAR_CACHE["data"] = raw
                    self._set_headers(200)
                    self.wfile.write(raw)
                    return
            except Exception as e:
                if _CALENDAR_CACHE["data"] is not None:
                    self._set_headers(200)
                    self.wfile.write(_CALENDAR_CACHE["data"])
                    return
                self._set_headers(502)
                self.wfile.write(json.dumps({"error": f"Failed to fetch calendar: {e}"}).encode('utf-8'))
                return

        elif path in ('/us10y', '/api/us10y', '/yields'):
            now_ts = time.time()
            if _US10Y_CACHE["data"] is not None and (now_ts - _US10Y_CACHE["ts"]) < 300:
                self._set_headers(200)
                self.wfile.write(json.dumps(_US10Y_CACHE["data"]).encode('utf-8'))
                return
            try:
                req = urllib.request.Request(
                    "https://query1.finance.yahoo.com/v8/finance/chart/%5ETNX?range=10d&interval=1d",
                    headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
                )
                with urllib.request.urlopen(req, timeout=4) as response:
                    payload = json.loads(response.read().decode('utf-8'))
                result = (payload.get("chart", {}).get("result") or [None])[0]
                closes = []
                if result:
                    raw_closes = result.get("indicators", {}).get("quote", [{}])[0].get("close", [])
                    closes = [float(c) for c in raw_closes if c is not None]
                if len(closes) >= 2:
                    latest = closes[-1]
                    ref_idx = max(0, len(closes) - 6)
                    ref_val = closes[ref_idx]
                    chg_5d_pct = ((latest - ref_val) / ref_val) * 100.0 if ref_val else 0.0
                    chg_5d_bps = (latest - ref_val) * 100.0
                    data = {
                        "yield_pct": round(latest, 3),
                        "prev_5d_yield_pct": round(ref_val, 3),
                        "chg_5d_pct": round(chg_5d_pct, 2),
                        "chg_5d_bps": round(chg_5d_bps, 1),
                        "source": "yahoo:^TNX"
                    }
                    _US10Y_CACHE["ts"] = now_ts
                    _US10Y_CACHE["data"] = data
                    self._set_headers(200)
                    self.wfile.write(json.dumps(data).encode('utf-8'))
                    return
                raise ValueError("Insufficient ^TNX close data")
            except Exception as e:
                fallback = {
                    "yield_pct": 4.25,
                    "prev_5d_yield_pct": 4.25,
                    "chg_5d_pct": 0.0,
                    "chg_5d_bps": 0.0,
                    "source": "fallback",
                    "error": str(e)
                }
                self._set_headers(200)
                self.wfile.write(json.dumps(fallback).encode('utf-8'))
                return

        elif path in ('/account', '/account-information'):
            acc = mt5.account_info()
            if not acc:
                self._set_headers(500)
                self.wfile.write(json.dumps({"error": "Failed to get account info from MT5", "connected": False}).encode('utf-8'))
                return

            res = {
                "connected": True,
                "login": acc.login,
                "name": acc.name,
                "server": acc.server,
                "balance": acc.balance,
                "equity": acc.equity,
                "profit": acc.profit,
                "margin": acc.margin,
                "freeMargin": acc.margin_free,
                "marginLevel": acc.margin_level,
                "leverage": acc.leverage,
                "currency": acc.currency,
                "company": acc.company,
                "tradeAllowed": acc.trade_allowed
            }
            self._set_headers(200)
            self.wfile.write(json.dumps(res).encode('utf-8'))
            return

        elif path == '/positions':
            positions = mt5.positions_get()
            pos_list = []
            if positions:
                for p in positions:
                    pos_list.append({
                        "ticket": p.ticket,
                        "symbol": p.symbol,
                        "type": "BUY" if p.type == 0 else "SELL",
                        "volume": p.volume,
                        "priceOpen": p.price_open,
                        "priceCurrent": p.price_current,
                        "sl": p.sl,
                        "tp": p.tp,
                        "profit": p.profit,
                        "swap": p.swap,
                        "comment": p.comment,
                        "time": p.time
                    })
            self._set_headers(200)
            self.wfile.write(json.dumps({"positions": pos_list, "total": len(pos_list)}).encode('utf-8'))
            return

        elif path in ('/orders', '/pending-orders'):
            orders = mt5.orders_get()
            orders_list = []
            if orders:
                for o in orders:
                    type_str = "BUY LIMIT" if o.type == 2 else ("SELL LIMIT" if o.type == 3 else ("BUY STOP" if o.type == 4 else ("SELL STOP" if o.type == 5 else str(o.type))))
                    orders_list.append({
                        "ticket": o.ticket,
                        "symbol": o.symbol,
                        "type": type_str,
                        "volume": o.volume_current,
                        "priceOpen": o.price_open,
                        "sl": o.sl,
                        "tp": o.tp,
                        "state": o.state,
                        "comment": o.comment,
                        "timeSetup": o.time_setup
                    })
            self._set_headers(200)
            self.wfile.write(json.dumps({"orders": orders_list, "total": len(orders_list)}).encode('utf-8'))
            return

        elif path == '/prices':
            query = urllib.parse.parse_qs(parsed_url.query)
            raw_syms = query.get('symbols', [''])[0]
            if raw_syms:
                symbols = [s.strip().upper().replace('/', '') for s in raw_syms.split(',') if s.strip()]
            else:
                symbols = [
                    'XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'USDCAD', 'AUDUSD', 'NZDUSD', 'USDCHF',
                    'GBPJPY', 'EURJPY', 'EURGBP', 'XAGUSD', 'USOIL', 'US30', 'NAS100', 'SPX500', 'GER40', 'BTCUSD', 'ETHUSD'
                ]
            fallback_map = {
                'XAUUSD': 4142.20, 'XAGUSD': 34.15, 'EURUSD': 1.1212, 'GBPUSD': 1.3305,
                'USDJPY': 153.40, 'USDCHF': 0.8640, 'AUDUSD': 0.6720, 'USDCAD': 1.3790,
                'NZDUSD': 0.6080, 'GBPJPY': 204.10, 'EURJPY': 171.95, 'EURGBP': 0.8428,
                'USOIL': 71.40, 'UKOIL': 75.10, 'BTCUSD': 81950.0, 'ETHUSD': 2840.0,
                'SOLUSD': 188.50, 'US30': 42850.0, 'NAS100': 20340.0, 'SPX500': 5860.0, 'GER40': 19480.0
            }
            prices = {}
            for sym in symbols:
                broker_sym = get_symbol_name(sym)
                tick = mt5.symbol_info_tick(broker_sym)
                if tick and (tick.bid > 0 or tick.ask > 0):
                    bid = tick.bid if tick.bid > 0 else tick.ask
                    ask = tick.ask if tick.ask > 0 else tick.bid
                    prices[sym] = {
                        "symbol": sym,
                        "brokerSymbol": broker_sym,
                        "bid": bid,
                        "ask": ask,
                        "price": (bid + ask) / 2.0,
                        "spread": abs(ask - bid),
                        "time": tick.time
                    }
                else:
                    fb_price = fallback_map.get(sym, 1.0000)
                    prices[sym] = {
                        "symbol": sym,
                        "brokerSymbol": broker_sym,
                        "bid": fb_price,
                        "ask": fb_price,
                        "price": fb_price,
                        "spread": 0.0002,
                        "time": 0
                    }
            self._set_headers(200)
            self.wfile.write(json.dumps(prices).encode('utf-8'))
            return

        elif path in ('/symbol-info', '/symbol'):
            query = urllib.parse.parse_qs(parsed_url.query)
            sym = query.get('symbol', ['XAUUSD'])[0]
            broker_sym = get_symbol_name(sym)
            info = mt5.symbol_info(broker_sym)
            tick = mt5.symbol_info_tick(broker_sym)
            acc = mt5.account_info()
            if not info:
                self._set_headers(404)
                self.wfile.write(json.dumps({"error": f"Symbol {sym} ({broker_sym}) not found"}).encode('utf-8'))
                return

            tick_size = float(info.trade_tick_size or info.point or 0.01)
            tick_value = float(info.trade_tick_value or 0.0)
            contract_size = float(info.trade_contract_size or 100.0)
            # Exact account-currency value of a 1.0 price move per 1.00 lot (handles Standard, Zero, and Cent automatically)
            point_value = (tick_value / tick_size) if (tick_size > 0 and tick_value > 0) else contract_size
            spread = abs(tick.ask - tick.bid) if (tick and tick.ask > 0 and tick.bid > 0) else float(info.spread * info.point)

            res = {
                "symbol": sym,
                "brokerSymbol": broker_sym,
                "contractSize": contract_size,
                "point": float(info.point),
                "digits": int(info.digits),
                "tickSize": tick_size,
                "tickValue": tick_value,
                "pointValue": round(point_value, 6),
                "volumeMin": float(info.volume_min or 0.01),
                "volumeMax": float(info.volume_max or 100.0),
                "volumeStep": float(info.volume_step or 0.01),
                "spread": spread,
                "spreadPoints": int(info.spread or 0),
                "leverage": int(acc.leverage) if (acc and acc.leverage) else 200,
                "currency": acc.currency if acc else "USD",
            }
            self._set_headers(200)
            self.wfile.write(json.dumps(res).encode('utf-8'))
            return

        elif path == '/candles':
            query = urllib.parse.parse_qs(parsed_url.query)
            sym = query.get('symbol', ['XAUUSD'])[0]
            tf_str = query.get('timeframe', ['M15'])[0].upper()
            count = min(int(query.get('count', [100])[0]), 500)

            tf_map = {
                'M1': mt5.TIMEFRAME_M1,
                'M5': mt5.TIMEFRAME_M5,
                'M15': mt5.TIMEFRAME_M15,
                'M30': mt5.TIMEFRAME_M30,
                'H1': mt5.TIMEFRAME_H1,
                'H4': mt5.TIMEFRAME_H4,
                'D1': mt5.TIMEFRAME_D1,
            }
            tf = tf_map.get(tf_str, mt5.TIMEFRAME_M15)
            broker_sym = get_symbol_name(sym)
            sym_info = mt5.symbol_info(broker_sym)
            digits = sym_info.digits if (sym_info and sym_info.digits is not None and sym_info.digits > 0) else (
                4 if ('USD' in sym and 'XAU' not in sym and 'BTC' not in sym) else 2
            )

            rates = mt5.copy_rates_from_pos(broker_sym, tf, 0, count)
            candle_list = []
            if rates is not None and len(rates) > 0:
                for r in rates:
                    candle_list.append({
                        "time": int(r['time']),
                        "open": round(float(r['open']), digits),
                        "high": round(float(r['high']), digits),
                        "low": round(float(r['low']), digits),
                        "close": round(float(r['close']), digits),
                        "volume": int(r['tick_volume'])
                    })

            self._set_headers(200)
            self.wfile.write(json.dumps({
                "symbol": sym,
                "brokerSymbol": broker_sym,
                "timeframe": tf_str,
                "candles": candle_list,
                "count": len(candle_list)
            }).encode('utf-8'))
            return

        else:
            self._set_headers(404)
            self.wfile.write(json.dumps({"error": f"Path not found: {path}"}).encode('utf-8'))

    def do_POST(self):
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path

        content_length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_length).decode('utf-8') if content_length > 0 else '{}'
        try:
            payload = json.loads(body)
        except Exception:
            payload = {}



        if path in ('/login', '/switch-account'):
            login = int(payload.get('login', 0))
            password = str(payload.get('password', ''))
            server = str(payload.get('server', ''))

            if not login or not server:
                self._set_headers(400)
                self.wfile.write(json.dumps({"error": "login and server are required"}).encode('utf-8'))
                return

            # Attempt login with smart alias resolution
            candidates = resolve_server_candidates(server)
            ok = False
            last_err = None
            successful_server = server
            for cand in candidates:
                try:
                    if password:
                        ok = mt5.login(login=login, password=password, server=cand)
                    else:
                        ok = mt5.login(login=login, server=cand)
                except Exception:
                    ok = False

                if not ok:
                    try:
                        if password:
                            ok = mt5.initialize(login=login, password=password, server=cand)
                        else:
                            ok = mt5.initialize(login=login, server=cand)
                    except Exception:
                        ok = False

                if ok:
                    successful_server = cand
                    break
                else:
                    last_err = mt5.last_error()

            if not ok:
                self._set_headers(401)
                self.wfile.write(json.dumps({
                    "success": False,
                    "error": f"MT5 login failed: {last_err}. Please ensure your trading password and login are correct.",
                    "errorCode": last_err[0] if isinstance(last_err, tuple) else last_err
                }).encode('utf-8'))
                return

            acc = mt5.account_info()
            self._set_headers(200)
            self.wfile.write(json.dumps({
                "success": True,
                "account": {
                    "login": acc.login,
                    "server": acc.server,
                    "balance": acc.balance,
                    "equity": acc.equity,
                    "currency": acc.currency
                }
            }).encode('utf-8'))
            return

        elif path in ('/order', '/trade'):
            symbol = payload.get('symbol', 'XAUUSD')
            action = payload.get('action', payload.get('actionType', 'BUY')).upper()
            order_kind = payload.get('orderType', 'MARKET').upper()
            target_price = float(payload.get('price', 0))
            is_limit = 'LIMIT' in order_kind or 'LIMIT' in action or (target_price > 0 and 'MARKET' not in order_kind)

            volume = float(payload.get('volume', 0.01))
            sl = float(payload.get('stopLoss', payload.get('sl', 0)))
            tp = float(payload.get('takeProfit', payload.get('tp', 0)))
            comment = str(payload.get('comment', 'Quantiq AI Trish Execution'))

            broker_sym = get_symbol_name(symbol)
            tick = mt5.symbol_info_tick(broker_sym)
            if not tick:
                self._set_headers(400)
                self.wfile.write(json.dumps({"error": f"Symbol {broker_sym} tick not found in MT5"}).encode('utf-8'))
                return

            is_buy = 'BUY' in action or 'BUY' in order_kind

            # Determine execution price and order type
            if is_limit:
                if target_price <= 0:
                    target_price = tick.bid if is_buy else tick.ask

                if is_buy:
                    order_type = mt5.ORDER_TYPE_BUY_LIMIT if target_price <= tick.ask else mt5.ORDER_TYPE_BUY_STOP
                else:
                    order_type = mt5.ORDER_TYPE_SELL_LIMIT if target_price >= tick.bid else mt5.ORDER_TYPE_SELL_STOP
                exec_price = target_price
            else:
                order_type = mt5.ORDER_TYPE_BUY if is_buy else mt5.ORDER_TYPE_SELL
                exec_price = tick.ask if is_buy else tick.bid

            # STRICT RISK:REWARD SANITIZATION
            # Ensure Stop Loss is on protective side and Take Profit is NEVER smaller than Stop Loss
            decimals = 5 if ('USD' in broker_sym and 'XAU' not in broker_sym and 'BTC' not in broker_sym and 'US30' not in broker_sym) else 2
            if sl > 0 and tp > 0:
                if is_buy:
                    if sl >= exec_price:
                        sl = round(exec_price * 0.997, decimals)
                    if tp <= exec_price:
                        tp = round(exec_price * 1.006, decimals)
                    sl_dist = abs(exec_price - sl)
                    tp_dist = abs(tp - exec_price)
                    if tp_dist < sl_dist:
                        # Force TP to at least 2.0x SL distance
                        tp = round(exec_price + (sl_dist * 2.0), decimals)
                else:
                    if sl <= exec_price:
                        sl = round(exec_price * 1.003, decimals)
                    if tp >= exec_price:
                        tp = round(exec_price * 0.994, decimals)
                    sl_dist = abs(sl - exec_price)
                    tp_dist = abs(exec_price - tp)
                    if tp_dist < sl_dist:
                        # Force TP to at least 2.0x SL distance
                        tp = round(exec_price - (sl_dist * 2.0), decimals)

            if is_limit:
                request = {
                    "action": mt5.TRADE_ACTION_PENDING,
                    "symbol": broker_sym,
                    "volume": volume,
                    "type": order_type,
                    "price": exec_price,
                    "sl": sl,
                    "tp": tp,
                    "deviation": 20,
                    "magic": 888999,
                    "comment": comment,
                    "type_time": mt5.ORDER_TIME_GTC,
                    "type_filling": mt5.ORDER_FILLING_RETURN,
                }
            else:
                request = {
                    "action": mt5.TRADE_ACTION_DEAL,
                    "symbol": broker_sym,
                    "volume": volume,
                    "type": order_type,
                    "price": exec_price,
                    "sl": sl,
                    "tp": tp,
                    "deviation": 20,
                    "magic": 888999,
                    "comment": comment,
                    "type_time": mt5.ORDER_TIME_GTC,
                    "type_filling": mt5.ORDER_FILLING_IOC,
                }

            result = mt5.order_send(request)
            if not is_limit and (result is None or result.retcode != mt5.TRADE_RETCODE_DONE):
                # If IOC failed for market order, retry with FOK
                request["type_filling"] = mt5.ORDER_FILLING_FOK
                result = mt5.order_send(request)

            if result is None or result.retcode != mt5.TRADE_RETCODE_DONE:
                err_msg = result.comment if result else str(mt5.last_error())
                self._set_headers(400)
                self.wfile.write(json.dumps({
                    "success": False,
                    "error": f"Trade execution failed: {err_msg}",
                    "retcode": result.retcode if result else None
                }).encode('utf-8'))
                return

            self._set_headers(200)
            self.wfile.write(json.dumps({
                "success": True,
                "orderId": str(result.order),
                "deal": str(result.deal),
                "volume": result.volume or volume,
                "price": result.price or exec_price,
                "symbol": broker_sym,
                "isLimit": is_limit,
                "orderType": "LIMIT" if is_limit else "MARKET",
                "sl": sl,
                "tp": tp,
                "comment": result.comment
            }).encode('utf-8'))
            return

        elif path in ('/cancel-order', '/delete-order'):
            ticket = int(payload.get('ticket', payload.get('order', 0)))
            if not ticket:
                self._set_headers(400)
                self.wfile.write(json.dumps({"error": "ticket is required"}).encode('utf-8'))
                return

            cancel_req = {
                "action": mt5.TRADE_ACTION_REMOVE,
                "order": ticket,
            }
            res = mt5.order_send(cancel_req)
            if res is None or res.retcode != mt5.TRADE_RETCODE_DONE:
                self._set_headers(400)
                self.wfile.write(json.dumps({
                    "success": False,
                    "error": res.comment if res else str(mt5.last_error())
                }).encode('utf-8'))
                return

            self._set_headers(200)
            self.wfile.write(json.dumps({"success": True, "ticket": ticket}).encode('utf-8'))
            return

        elif path in ('/modify', '/modify-position', '/modify-sl'):
            ticket = int(payload.get('ticket', payload.get('position', 0)))
            new_sl = float(payload.get('sl', payload.get('stopLoss', 0)))
            new_tp = float(payload.get('tp', payload.get('takeProfit', 0)))

            if not ticket:
                self._set_headers(400)
                self.wfile.write(json.dumps({"error": "ticket is required"}).encode('utf-8'))
                return

            positions = mt5.positions_get(ticket=ticket)
            if not positions:
                self._set_headers(404)
                self.wfile.write(json.dumps({"error": f"Position ticket {ticket} not found in MT5"}).encode('utf-8'))
                return

            pos = positions[0]
            cur_sl = new_sl if new_sl > 0 else pos.sl
            cur_tp = new_tp if new_tp > 0 else pos.tp

            modify_req = {
                "action": mt5.TRADE_ACTION_SLTP,
                "position": pos.ticket,
                "symbol": pos.symbol,
                "sl": cur_sl,
                "tp": cur_tp,
            }

            res = mt5.order_send(modify_req)
            if res is None or res.retcode != mt5.TRADE_RETCODE_DONE:
                self._set_headers(400)
                self.wfile.write(json.dumps({
                    "success": False,
                    "error": res.comment if res else str(mt5.last_error()),
                    "retcode": res.retcode if res else None
                }).encode('utf-8'))
                return

            self._set_headers(200)
            self.wfile.write(json.dumps({
                "success": True,
                "ticket": ticket,
                "sl": cur_sl,
                "tp": cur_tp,
                "message": f"Position #{ticket} SL/TP modified successfully"
            }).encode('utf-8'))
            return

        elif path == '/close':
            ticket = int(payload.get('ticket', 0))
            if not ticket:
                self._set_headers(400)
                self.wfile.write(json.dumps({"error": "ticket is required"}).encode('utf-8'))
                return

            positions = mt5.positions_get(ticket=ticket)
            if not positions:
                self._set_headers(404)
                self.wfile.write(json.dumps({"error": f"Position ticket {ticket} not found"}).encode('utf-8'))
                return

            pos = positions[0]
            req_vol = float(payload.get('volume', 0))
            close_vol = req_vol if (0 < req_vol <= pos.volume) else pos.volume

            close_type = mt5.ORDER_TYPE_SELL if pos.type == 0 else mt5.ORDER_TYPE_BUY
            tick = mt5.symbol_info_tick(pos.symbol)
            price = tick.bid if pos.type == 0 else tick.ask

            close_req = {
                "action": mt5.TRADE_ACTION_DEAL,
                "symbol": pos.symbol,
                "volume": close_vol,
                "type": close_type,
                "position": pos.ticket,
                "price": price,
                "deviation": 20,
                "magic": 888999,
                "comment": f"Quantiq AI {'Partial' if close_vol < pos.volume else 'Full'} Close",
                "type_time": mt5.ORDER_TIME_GTC,
                "type_filling": mt5.ORDER_FILLING_IOC,
            }

            res = mt5.order_send(close_req)
            if res is None or res.retcode != mt5.TRADE_RETCODE_DONE:
                # Retry with FOK filling
                close_req["type_filling"] = mt5.ORDER_FILLING_FOK
                res = mt5.order_send(close_req)

            if res is None or res.retcode != mt5.TRADE_RETCODE_DONE:
                self._set_headers(400)
                self.wfile.write(json.dumps({
                    "success": False,
                    "error": res.comment if res else str(mt5.last_error())
                }).encode('utf-8'))
                return

            rem_vol = round(pos.volume - close_vol, 2)
            self._set_headers(200)
            self.wfile.write(json.dumps({
                "success": True, 
                "ticket": ticket, 
                "deal": res.deal,
                "volumeClosed": close_vol,
                "remainingVolume": rem_vol
            }).encode('utf-8'))
            return

        else:
            self._set_headers(404)
            self.wfile.write(json.dumps({"error": f"Path not found: {path}"}).encode('utf-8'))

    def log_message(self, format, *args):
        # Clean logging
        sys.stderr.write(f"[MT5 Bridge] {self.address_string()} - {format % args}\n")

def run():
    print("=" * 60)
    print(" QUANTIQ DIRECT METATRADER 5 BRIDGE")
    print(" Connecting directly to local running MT5 (terminal64.exe)...")
    print("=" * 60)

    print(f"-> HTTP Bridge listening on http://127.0.0.1:{PORT}")
    print("=" * 60)

    server = ThreadedHTTPServer(('127.0.0.1', PORT), MT5BridgeHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        mt5.shutdown()
        print("MT5 Bridge stopped.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        mt5.shutdown()
        print("MT5 Bridge stopped.")

if __name__ == '__main__':
    run()
