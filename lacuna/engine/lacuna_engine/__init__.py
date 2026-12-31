"""Lacuna engine: the private crawler behind the vault.

Five planes, each a module: discover (find candidate records), acquire (fetch politely, fingerprint, log custody),
read (text from every page, OCR tiers 0-3), reason (split claims, find the paper, apply the label rules), map (the
board's graph). audit gates everything: if Documented precision on the gold set falls under 95%, the engine pauses and
will not export. It runs on the owner's own machines, never on a hosted service.
"""
__version__ = "0.1.0"
