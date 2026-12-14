#!/usr/bin/env python3
"""Rebuilds the PNG icons from icons/png.b64.json (they are stored as text in this repo)."""
import base64, json, os
here = os.path.dirname(os.path.abspath(__file__))
for name, data in json.load(open(os.path.join(here, 'png.b64.json'))).items():
    open(os.path.join(here, name), 'wb').write(base64.b64decode(data))
    print('wrote', name)
