#!/usr/bin/env python3
"""Assemble apps-script/Code.gs (the single file pasted/deployed into Apps Script) from its three parts:
   apps-script/Code.base.gs   web-app endpoints (ping, dash, nse, wl_*, calls_* routes …)
   calls_engine.js            the pure-JS calls engine (JCE) — identical file the terminal loads
   apps-script/Radar.server.gs  radar screening data (qstat, qfund)
   apps-script/Compliance.server.gs AP compliance vault + broker mail (ap_*)
   apps-script/Prune.server.gs nightly Drive clean-up of client uploads
   apps-script/Params.server.gs logic parameters from the master Google Sheet (action=params)
   apps-script/Calls.server.gs  call book (08:10 build, 16:05 reconcile, Drive JC_Calls.json, triggers)
Run from the repo root:  python3 pipeline/build_gs.py"""
import pathlib
r = pathlib.Path(__file__).resolve().parent.parent
base = (r / 'apps-script/Code.base.gs').read_text()
eng = (r / 'calls_engine.js').read_text()
srv = (r / 'apps-script/Calls.server.gs').read_text()
tg = (r / 'apps-script/Telegram.server.gs').read_text()
cl = (r / 'apps-script/Clients.server.gs').read_text()
rd = (r / 'apps-script/Radar.server.gs').read_text()
vs = (r / 'apps-script/Visitors.server.gs').read_text()
up = (r / 'apps-script/Uploads.server.gs').read_text()
pr = (r / 'apps-script/Prune.server.gs').read_text()
pm = (r / 'apps-script/Params.server.gs').read_text()
ap = (r / 'apps-script/Compliance.server.gs').read_text()
out = base.rstrip() + '\n\n/* ===================== calls_engine.js (JCE) — generated, do not edit here ===================== */\n' + eng.rstrip() + '\n\n' + srv.lstrip() + '\n\n' + tg.lstrip() + '\n\n' + cl.lstrip() + '\n\n' + rd.lstrip() + '\n\n' + vs.lstrip() + '\n\n' + up.lstrip() + '\n\n' + pr.lstrip() + '\n\n' + pm.lstrip() + '\n\n' + ap.lstrip()
(r / 'apps-script/Code.gs').write_text(out)
print('Code.gs', len(out.encode()), 'bytes')
