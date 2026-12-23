"""Reads the tables HEASARC sends."""
import base64
import struct
import xml.etree.ElementTree as ET

strip = lambda t: t.split('}')[-1]


def read_votable(path):
    root = ET.parse(path).getroot()
    fields = [(f.get('name'), f.get('datatype')) for f in root.iter() if strip(f.tag) == 'FIELD']
    # HEASARC sends the rows as packed binary whatever you ask for: text is a length and then its bytes.
    raw = base64.b64decode(next(e.text for e in root.iter() if strip(e.tag) == 'STREAM'))
    rows, at = [], 0
    while at < len(raw):
        row = {}
        for name, kind in fields:
            if kind == 'char':
                n = struct.unpack_from('>i', raw, at)[0]
                row[name], at = raw[at + 4:at + 4 + n].decode('latin1').strip(), at + 4 + n
            else:
                code = {'double': '>d', 'float': '>f', 'short': '>h', 'int': '>i', 'long': '>q'}[kind]
                row[name], at = struct.unpack_from(code, raw, at)[0], at + struct.calcsize(code)
        rows.append(row)
    return rows
