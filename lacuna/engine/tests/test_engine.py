"""Engine tests: custody, dedup, politeness, the label rules, OCR agreement, the audit gate, local-only models.
Run: python3 -m unittest discover -s lacuna/engine/tests     (no network: a local server stands in for archives)"""
import http.server, json, os, shutil, sys, tempfile, threading, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE))

def fresh():
    d = tempfile.mkdtemp(prefix="lacuna-test-"); os.environ["LACUNA_VAR"] = d; os.environ["LACUNA_EXPORT"] = os.path.join(d, "out", "vault.json")
    from lacuna_engine import db; db.reset(); return d

SRC = {"id": "t", "custodian": "Test Archive", "kind": "primary", "layer": "live", "hosts": []}

def add_doc(text_pages, kind="primary", custodian="Test Archive", source_id="t", url=None, tiers=None, second=None):
    """A read document straight into the vault: pages of text, optional tiers and a second engine family's readings."""
    from lacuna_engine import store, read
    data = ("\f".join(text_pages) + (url or "")).encode()
    src = dict(SRC, id=source_id, kind=kind, custodian=custodian)
    sha = store.record(data, url=url or f"https://example.test/{abs(hash(data))}.txt", final_url=url or "x", via="live", host="example.test", status=200, source=src, ctype="text/plain", meta={})
    for i, t in enumerate(text_pages, 1):
        tier = (tiers or [0] * len(text_pages))[i - 1]
        rs = [dict(engine="tesseract" if tier else "plain-text", family="tesseract" if tier else "native", text=t, conf=90.0)]
        if second: rs.append(dict(engine="pp-ocr", family="paddle", text=second[i - 1], conf=88.0))
        read._keep(sha, i, tier, True, rs, False)
    return sha

class Custody(unittest.TestCase):
    def setUp(self): self.d = fresh()
    def tearDown(self): shutil.rmtree(self.d, ignore_errors=True)
    def test_chain_and_tamper(self):
        from lacuna_engine import store, db
        sha = add_doc(["A page about the record."])
        self.assertEqual(store.verify(), (True, None))
        db.x("UPDATE custody SET body=? WHERE seq=0", '{"sha256":"%s","url":"elsewhere"}' % sha)
        ok, why = store.verify(); self.assertFalse(ok); self.assertIn("altered", why)
    def test_missing_original(self):
        from lacuna_engine import store
        sha = add_doc(["x"]); p = store.blob_path(sha); os.chmod(p, 0o600); p.unlink()
        ok, why = store.verify(); self.assertFalse(ok); self.assertIn("missing", why)
    def test_same_bytes_two_places_is_one_document(self):
        from lacuna_engine import store, db
        for u in ("https://a.test/m.pdf", "https://b.test/copy.pdf"):
            store.record(b"%PDF-same bytes", url=u, final_url=u, via="live", host="h", status=200, source=SRC, ctype="application/pdf", meta={})
        self.assertEqual(db.one("SELECT COUNT(*) c FROM documents")["c"], 1)
        self.assertEqual(db.one("SELECT COUNT(*) c FROM sightings")["c"], 2)

class _H(http.server.BaseHTTPRequestHandler):
    routes = {}; hits = []
    def log_message(self, *a): pass
    def do_GET(self):
        _H.hits.append((self.path, self.headers.get("User-Agent")))
        code, ctype, body, extra = _H.routes.get(self.path, (404, "text/plain", b"no", {}))
        self.send_response(code); self.send_header("Content-Type", ctype)
        for k, v in extra.items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)

class Politeness(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _H); threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.host = f"127.0.0.1:{cls.srv.server_address[1]}"
    @classmethod
    def tearDownClass(cls): cls.srv.shutdown()
    def setUp(self):
        self.d = fresh(); _H.hits.clear(); self.slept = []; self.t = [0.0]
        _H.routes = {"/robots.txt": (200, "text/plain", b"User-agent: *\nDisallow: /private/\n", {}),
                     "/rec.pdf": (200, "application/pdf", b"%PDF-1.3 record", {}), "/private/x.pdf": (200, "application/pdf", b"%PDF-no", {}),
                     "/busy.pdf": (503, "text/plain", b"busy", {"Retry-After": "1"})}
        self.src = dict(SRC, hosts=[self.host], archive_first=False)
    def tearDown(self): shutil.rmtree(self.d, ignore_errors=True)
    def fetcher(self):
        from lacuna_engine import acquire
        def sleep(s): self.slept.append(s); self.t[0] += s
        return acquire.Fetcher(sources={"sources": [self.src]}, sleep=sleep, clock=lambda: self.t[0], archives=False)
    def url(self, p): return f"http://{self.host}{p}"
    def test_fetch_records_and_identifies_itself(self):
        from lacuna_engine import config
        f = self.fetcher(); sha, how = f.fetch(self.url("/rec.pdf"), self.src)
        self.assertEqual(how, "live"); self.assertTrue(all(ua == config.USER_AGENT for _, ua in _H.hits))
        self.assertEqual(f.fetch(self.url("/rec.pdf"), self.src), (sha, "vault"))  # never the same address twice
        self.assertEqual([p for p, _ in _H.hits].count("/rec.pdf"), 1)
    def test_robots_obeyed(self):
        from lacuna_engine.acquire import Refused
        with self.assertRaises(Refused) as e: self.fetcher().fetch(self.url("/private/x.pdf"), self.src)
        self.assertIn("robots", str(e.exception)); self.assertNotIn("/private/x.pdf", [p for p, _ in _H.hits])
    def test_rate_two_to_five_seconds(self):
        f = self.fetcher(); f.fetch(self.url("/rec.pdf"), self.src); _H.routes["/rec2.pdf"] = (200, "application/pdf", b"%PDF-2", {})
        f.fetch(self.url("/rec2.pdf"), self.src)
        self.assertTrue(self.slept and all(2.0 <= s <= 5.0 for s in self.slept), self.slept)
    def test_off_list_host_refused_without_contact(self):
        from lacuna_engine.acquire import Refused
        with self.assertRaises(Refused): self.fetcher().fetch("https://not-listed.example/x.pdf", self.src)
    def test_503_slows_then_stops_host(self):
        from lacuna_engine.acquire import Refused
        from lacuna_engine import db
        with self.assertRaises(Refused) as e: self.fetcher().fetch(self.url("/busy.pdf"), self.src)
        self.assertIn("stopped", str(e.exception)); self.assertTrue(db.one("SELECT halted FROM hosts WHERE host=?", self.host)["halted"])
        self.assertEqual([p for p, _ in _H.hits].count("/busy.pdf"), 3)
    def test_kill_switch(self):
        from lacuna_engine.acquire import Refused
        from lacuna_engine import config
        config.var("STOP").write_text("now", "utf-8")
        with self.assertRaises(Refused) as e: self.fetcher().fetch(self.url("/rec.pdf"), self.src)
        self.assertIn("kill switch", str(e.exception))
    def test_the_stop_line_on_the_crawler_page_works(self):
        from lacuna_engine.acquire import Refused
        _H.routes["/robots.txt"] = (200, "text/plain", b"User-agent: MentifaberRecords\nDisallow: /\n", {})
        with self.assertRaises(Refused): self.fetcher().fetch(self.url("/rec.pdf"), self.src)
        page = open(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(HERE))), "crawler", "index.html"), encoding="utf-8").read()
        self.assertIn("User-agent: MentifaberRecords", page)
    def test_robots_redirect_to_homepage_means_no_rules(self):
        _H.routes["/robots.txt"] = (302, "text/html", b"moved", {"Location": "/index.php"})
        sha, _ = self.fetcher().fetch(self.url("/private/x.pdf"), self.src); self.assertTrue(sha)
    def test_unreadable_robots_means_stay_out(self):
        from lacuna_engine.acquire import Refused
        _H.routes["/robots.txt"] = (500, "text/plain", b"err", {})
        with self.assertRaises(Refused) as e: self.fetcher().fetch(self.url("/rec.pdf"), self.src)
        self.assertIn("staying out", str(e.exception))

def claim(sub, sources=("t",)):
    return dict(sub, sources=list(sources))

class Labels(unittest.TestCase):
    def setUp(self): self.d = fresh()
    def tearDown(self): shutil.rmtree(self.d, ignore_errors=True)
    def judge(self, sub, sources=("t",)):
        from lacuna_engine import reason
        return reason.judge(sub, list(sources))
    def test_not_searched_is_a_gap(self):
        j = self.judge({"text": "x", "match": [["x"]]}); self.assertIsNone(j["label"]); self.assertEqual(j["rule"], "gap:not-searched")
    def test_documented_needs_primary(self):
        add_doc(["The committee approved the budget for the dam on 3 May 1960."])
        j = self.judge({"text": "The committee approved the budget.", "asserts": "exists", "match": [["committee"], ["approved"], ["budget"]]})
        self.assertEqual(j["label"], "documented"); self.assertEqual(j["evidence"][0]["page"], 1)
    def test_secondary_only_is_proposed(self):
        add_doc(["A magazine says the committee approved the budget."], kind="secondary", custodian="Magazine", source_id="m")
        j = self.judge({"text": "The committee approved the budget.", "asserts": "exists", "match": [["committee"], ["approved"], ["budget"]]}, ("m",))
        self.assertEqual(j["label"], "proposed"); self.assertEqual(j["rule"], "proposed:secondary-only")
    def test_intent_is_not_execution(self):
        add_doc(["We could sink a boat near the harbour to blame the enemy."])
        j = self.judge({"text": "They sank a boat.", "asserts": "happened", "match": [["sink", "sank"], ["boat"]]})
        self.assertEqual(j["label"], "proposed")
    def test_reported_act_is_documented(self):
        add_doc(["The test was conducted over the harbour in 1950 and the spray was carried out by ship."])
        j = self.judge({"text": "The spray test happened.", "asserts": "happened", "match": [["spray"], ["carried out", "conducted"]]})
        self.assertEqual(j["label"], "documented")
    def test_primary_contradiction_is_disputed(self):
        add_doc(["The device was effective in every trial."], source_id="t")
        add_doc(["Review: the device was not effective in any trial; no evidence it worked."], custodian="Other Archive", source_id="t")
        j = self.judge({"text": "The device worked.", "asserts": "exists", "match": [["device"], ["effective"]], "against": ["not effective", "no evidence"]})
        self.assertEqual(j["label"], "disputed"); self.assertEqual({e["role"] for e in j["evidence"]}, {"supports", "contradicts"})
    def test_searched_nothing_is_no_evidence_with_its_search(self):
        add_doc(["An unrelated record about harbour fees."])
        j = self.judge({"text": "Aliens landed.", "match": [["aliens"], ["landed"]]})
        self.assertEqual(j["label"], "none"); self.assertEqual(j["searched"]["documents"], 1); self.assertIn("Not disproven", j["why"])
    def test_unreadable_pages_block_no_evidence(self):
        from lacuna_engine import db
        sha = add_doc(["An unrelated record."], tiers=[3], second=["Something else entirely."])
        db.x("UPDATE pages SET agreed=0 WHERE sha256=?", sha)
        j = self.judge({"text": "Aliens landed.", "match": [["aliens"], ["landed"]]})
        self.assertIsNone(j["label"]); self.assertEqual(j["rule"], "gap:not-fully-searched")
    def test_number_disagreement_blocks_documented(self):
        add_doc(["The order dated 12 March 1962 approved 40 aircraft."], tiers=[1], second=["The order dated 12 March 1962 approved 46 aircraft."])
        j = self.judge({"text": "The order approved aircraft.", "asserts": "exists", "match": [["order"], ["approved"], ["aircraft"]]})
        self.assertIsNone(j["label"]); self.assertEqual(j["rule"], "gap:unreadable")
    def test_ocr_confusions_still_agree_and_are_shown(self):
        add_doc(["We could sink a boatload of Cubans enroute to Florida."], tiers=[1], second=["We could sink a boatioad of Cubans enroute to Florlda."])
        j = self.judge({"text": "The plan suggested sinking a boatload.", "asserts": "exists", "match": [["sink"], ["boatload"]]})
        self.assertEqual(j["label"], "documented"); self.assertIn(["boatload", "boatioad"], j["evidence"][0]["variants"])
    def test_header_junk_glued_to_a_sentence_does_not_break_agreement(self):
        # one OCR engine glues a garbled running header onto the sentence (no full stop between them); the claim's own
        # sentence reads the same in both readings, so it must still count as agreed, and the quote leaves the junk out
        add_doc(["SrEGIAL TANUtIRS HUTURN The terror campaign could be pointed at refugees. We could sink a boatload of Cubans enroute to Florlda (real or simulated). We could foster attempts."],
                tiers=[1], second=["jaan i Ht refugees seeking nuvi ULUNCE The terror campaign could be pointed at refugees. We could sink a boatload of Cubans enroute to Florida (real or simulated). We could foster attempts."])
        j = self.judge({"text": "The plan suggested sinking a boatload.", "asserts": "exists", "match": [["sink"], ["boatload"], ["cubans"]]})
        self.assertEqual(j["label"], "documented", j["why"])
        self.assertTrue(j["evidence"][0]["quote"].startswith("We could sink a boatload"), j["evidence"][0]["quote"])
        self.assertNotIn("HUTURN", j["evidence"][0]["quote"])
    def test_a_question_or_a_denial_never_supports(self):
        add_doc(["Does this report prove a directed energy weapon was used? Readers keep asking."], kind="secondary", custodian="Blog", source_id="b")
        add_doc(["The panel found no evidence that a directed energy weapon was used."], kind="secondary", custodian="Paper", source_id="b")
        add_doc(["https://example.test/directed-energy-weapon-report"], kind="secondary", custodian="Upload", source_id="b")
        j = self.judge({"text": "A directed-energy weapon was used.", "asserts": "exists", "match": [["directed energy"], ["weapon"]]}, ("b",))
        self.assertEqual(j["label"], "none", j)
    def test_confidence_is_coarse_and_factored(self):
        add_doc(["The committee approved the budget."])
        c = self.judge({"text": "x", "asserts": "exists", "match": [["committee"], ["approved"]]})["confidence"]
        self.assertEqual(c["percent"] % 10, 0); self.assertEqual(len(c["factors"]), 6)
    def test_split_is_deterministic(self):
        from lacuna_engine import reason
        self.assertEqual(reason.split_claim("The navy planned the raid; the army carried it out, and the press never knew."),
                         ["The navy planned the raid", "the army carried it out", "the press never knew"])
        self.assertEqual(len(reason.split_claim("A planned the raid; B carried out the raid, and C covered it up.")), 3)

class Gaps(unittest.TestCase):
    def setUp(self): self.d = fresh()
    def tearDown(self): shutil.rmtree(self.d, ignore_errors=True)
    def test_cited_but_absent_record_becomes_a_work_order(self):
        from lacuna_engine import reason, db
        add_doc(["** Memorandum for the Chairman, Joint Chiefs of Staff, from Chief of Naval Operations, subjeat: \"Instances to Provoke Military Actions in Cuba (TS)\", dated 8 March 1962, on file in General Craig's office."])
        reason.find_gaps(lambda *a: None)
        g = db.one("SELECT * FROM gaps WHERE kind='referenced-but-absent'")
        self.assertIsNotNone(g); self.assertIn("Instances to Provoke Military Actions in Cuba", g["record"]); self.assertEqual(g["custodian"], "General Craig's office")
        self.assertEqual(db.one("SELECT kind FROM edges WHERE dst=?", "gap:" + g["id"])["kind"], "cites")

class Challenges(unittest.TestCase):
    def setUp(self): self.d = fresh()
    def tearDown(self): shutil.rmtree(self.d, ignore_errors=True)
    def test_challenge_needs_paper_and_stays_in_the_record(self):
        from lacuna_engine.__main__ import main
        from lacuna_engine import db, store
        f = os.path.join(self.d, "c.json")
        json.dump({"challenges": [{"subclaim": "x.1", "paper": "ab" * 32, "argument": "p.3 says otherwise", "at": "t"},
                                  {"subclaim": "x.1", "paper": "", "argument": "no paper"}]}, open(f, "w", encoding="utf-8"))
        main(["challenges", f]); main(["challenges", f])   # taking the same file twice adds nothing
        self.assertEqual(db.one("SELECT COUNT(*) c FROM challenges")["c"], 1)
        main(["rule", "1", "rejected", "page 3 is a draft"])
        r = db.one("SELECT * FROM challenges WHERE id=1"); self.assertEqual((r["outcome"], r["ruling"]), ("rejected", "page 3 is a draft"))
        self.assertEqual(store.verify(), (True, None))

class _Q(http.server.BaseHTTPRequestHandler):
    """A stand-in for the site's queue (GPT's Worker): GET /queue, POST /queue/<ticket>; plus one record to fetch."""
    queue, posted, seen_auth = [], {}, []
    def log_message(self, *a): pass
    def _send(self, code, body, ctype="application/json"):
        b = body if isinstance(body, bytes) else json.dumps(body).encode(); self.send_response(code); self.send_header("Content-Type", ctype); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        _Q.seen_auth.append((self.path, self.headers.get("Authorization")))
        if self.path.startswith("/api/lacuna/queue"): return self._send(200, _Q.queue)
        if self.path == "/robots.txt": return self._send(404, b"", "text/plain")
        if self.path == "/memo.txt": return self._send(200, b"MEMORANDUM. The committee approved the harbour dredging budget on 3 May 1960. Signed.", "text/plain")
        self._send(404, {})
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0); _Q.posted[self.path.rsplit("/", 1)[-1]] = json.loads(self.rfile.read(n) or b"null"); self._send(200, {"ok": True})

class Intake(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Q); threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.host = f"127.0.0.1:{cls.srv.server_address[1]}"
    @classmethod
    def tearDownClass(cls): cls.srv.shutdown()
    def setUp(self):
        self.d = fresh(); _Q.queue, _Q.posted, _Q.seen_auth = [], {}, []
        from lacuna_engine import intake
        intake.INTAKE_URL = f"http://{self.host}/api/lacuna"; os.environ["LACUNA_INTAKE_TOKEN"] = "test-token"
    def tearDown(self): shutil.rmtree(self.d, ignore_errors=True)
    def test_checks_refuse_targets_and_people(self):
        from lacuna_engine import intake
        for bad in ("see https://example.com/leak", "email jo@example.com about it", "call +1 555 123 4567 now ok", "my neighbour is a spy for them", "short"):
            self.assertFalse(intake.check(bad)[0], bad)
        self.assertTrue(intake.check("The committee approved the harbour dredging budget in 1960.")[0])
    def test_rules_split_without_models(self):
        from lacuna_engine import intake
        parts, how = intake.split("The committee approved the harbour dredging budget in 1960.")
        self.assertEqual(how, "rules"); self.assertTrue(parts and all(p["match"] for p in parts))
        self.assertIn(["committee"], parts[0]["match"])
    def test_question_to_stamped_result_round_trip(self):
        from lacuna_engine import intake, acquire, discover, db, store, audit
        _Q.queue = [{"ticket": "T1abc", "claim": "The committee approved the harbour dredging budget in 1960."},
                    {"ticket": "T2bad", "claim": "look at https://example.com and tell me"}]
        def fake_discover(fetcher, only=None, say=print):   # the archive's search answers with one record on the test server
            for sid in only: db.x("INSERT OR IGNORE INTO frontier(url, source, found_at) VALUES(?,?,?)", f"http://{self.host}/memo.txt", sid, store.now())
        orig = discover.run; discover.run = fake_discover
        def fetcher_for(src_list):
            return acquire.Fetcher(sources={"sources": src_list}, delay=0, sleep=lambda s: None, archives=False)
        f = fetcher_for([]); f.allowed.add(self.host)
        orig_gold = audit.gold; audit.gold = lambda: []
        try: n = intake.run(lambda *a: None, fetcher=f)
        finally: discover.run = orig; audit.gold = orig_gold
        self.assertEqual(n, 2)
        self.assertEqual(_Q.posted["T2bad"]["state"], "refused"); self.assertIn("address", _Q.posted["T2bad"]["note"])
        done = _Q.posted["T1abc"]; self.assertEqual(done["state"], "done", done)
        c = done["result"]["claims"][0]; self.assertEqual(c["heard"], "The committee approved the harbour dredging budget in 1960.")
        self.assertEqual(c["auto"], "rules"); self.assertTrue(c["subclaims"])
        for path, auth in _Q.seen_auth:   # the token goes to the site's queue only, never to an archive
            self.assertEqual(auth, "Bearer test-token" if path.startswith("/api/lacuna/") else None, path)
        self.assertEqual(store.verify(), (True, None))
    def test_daily_cap(self):
        from lacuna_engine import intake, store
        for i in range(intake.MAX_PER_DAY): store.log("asked", ticket=str(i))
        _Q.queue = [{"ticket": "T9", "claim": "The committee approved the harbour dredging budget in 1960."}]
        self.assertEqual(intake.run(lambda *a: None), 0); self.assertEqual(_Q.posted, {})

class Gate(unittest.TestCase):
    def setUp(self): self.d = fresh()
    def tearDown(self): shutil.rmtree(self.d, ignore_errors=True)
    def test_low_documented_precision_pauses_and_quarantines(self):
        from lacuna_engine import audit, db, mapper, config
        run = db.x("INSERT INTO runs(at) VALUES('now')").lastrowid
        for i in range(3): db.x("INSERT INTO labels(subclaim, claim, text, label, run, evidence, searched) VALUES(?,?,?,?,?,?,?)", f"c.{i}", "c", "t", "documented", run, "[]", "{}")
        orig = audit.gold; audit.gold = lambda: [dict(subclaim="c.0", label="documented"), dict(subclaim="c.1", label="proposed"), dict(subclaim="c.2", label="documented")]
        try: r = audit.measure(lambda *a: None)
        finally: audit.gold = orig
        self.assertTrue(r["paused"]); self.assertTrue(audit.paused())
        self.assertEqual(db.one("SELECT COUNT(*) c FROM labels WHERE quarantined=1")["c"], 3)
        self.assertIsNone(mapper.export(lambda *a: None))
    def test_failed_canary_pauses(self):
        from lacuna_engine import audit, db
        run = db.x("INSERT INTO runs(at) VALUES('now')").lastrowid
        db.x("INSERT INTO labels(subclaim, claim, text, label, run, evidence, searched) VALUES('k.1','k','t',NULL,?,'[]','{}')", run)
        orig = audit.gold; audit.gold = lambda: [dict(subclaim="k.1", label="documented", canary=True)]
        try: self.assertTrue(audit.measure(lambda *a: None)["paused"])
        finally: audit.gold = orig

class LocalOnly(unittest.TestCase):
    def test_cloud_model_refused(self):
        from lacuna_engine import models
        with self.assertRaises(models.NotLocal): models.chat({"name": "x", "family": "x", "url": "https://api.example.com/v1"}, "hi")
    def test_span_must_be_on_the_page(self):
        from lacuna_engine import extract
        self.assertTrue(extract.verify_span("sink a boatload", ["We could sink a  boatload of Cubans"]))
        self.assertFalse(extract.verify_span("sank a boatload", ["We could sink a boatload of Cubans"]))

if __name__ == "__main__": unittest.main()
