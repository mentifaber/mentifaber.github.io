"""The licence manifest is enforced: non-permissive core dependencies fail, and so does any unlisted third-party import."""
import ast, json, os, sys, unittest
ENGINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class Licences(unittest.TestCase):
    def setUp(self): self.m = json.load(open(os.path.join(ENGINE, "LICENSES.json"), encoding="utf-8"))
    def test_everything_is_permissive_or_a_labelled_plugin(self):
        ok = set(self.m["permissive"])
        for group in ("core", "tools", "python", "models"):
            for d in self.m[group]:
                if d["license"] in ok or d.get("plugin") or d.get("separate_process"): continue
                self.fail(f"{d['name']}: {d['license']} is not permissive and is not a labelled optional plug-in")
    def test_no_unlisted_imports(self):
        listed = {d["import"] for d in self.m["python"]}
        stdlib = set(sys.stdlib_module_names)
        for f in os.listdir(os.path.join(ENGINE, "lacuna_engine")):
            if not f.endswith(".py"): continue
            tree = ast.parse(open(os.path.join(ENGINE, "lacuna_engine", f), encoding="utf-8").read())
            for n in ast.walk(tree):
                names = [a.name for a in n.names] if isinstance(n, ast.Import) else [n.module] if isinstance(n, ast.ImportFrom) and n.level == 0 and n.module else []
                for name in names:
                    top = name.split(".")[0]
                    if top in stdlib or top == "lacuna_engine": continue
                    self.assertIn(top, listed, f"{f} imports {top}, which is not in LICENSES.json")

if __name__ == "__main__": unittest.main()
