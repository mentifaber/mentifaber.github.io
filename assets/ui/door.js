// The front door (#366): ask AutoFaber right on the home page, as a visitor, with no account. The question goes to the
// same visitor tier as the full app (/api/hive/chat, "Auto" model): free models and a daily allowance per connection.
// The conversation lives only in this tab; nothing is stored in the browser.
(() => {
  const form = document.querySelector("[data-ask]"); if (!form) return;
  const box = form.querySelector("textarea"), btn = form.querySelector("button"), out = document.querySelector(".ask-out");
  const log = out.querySelector(".ask-log"), more = out.querySelector("[data-ask-more]"), clear = out.querySelector("[data-ask-clear]"), go = out.querySelector(".ask-go");
  const msgs = []; let busy = false, first = "";
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // a light reading of the answer's markdown: headings, paragraphs, bullet lines, tables and **bold**; everything goes in as text, never as HTML
  const inline = (line, target) => line.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) target.appendChild(el("b", null, part.slice(2, -2))); else if (part) target.appendChild(document.createTextNode(part));
  });
  const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  function render(text, into) {
    for (const block of String(text).trim().split(/\n{2,}/)) {
      const rows = block.split("\n").filter((l) => l.trim());
      if (rows.length >= 2 && rows.every((l) => /^\s*\|.*\|\s*$/.test(l)) && /^[\s|:-]+$/.test(rows[1])) { // a table: header, rule, rows
        const wrap = into.appendChild(el("div", "tbl")), t = wrap.appendChild(el("table")), hr = t.appendChild(el("thead")).appendChild(el("tr")), tb = t.appendChild(el("tbody"));
        cells(rows[0]).forEach((c) => inline(c, hr.appendChild(el("th"))));
        rows.slice(2).forEach((r) => { const tr = tb.appendChild(el("tr")); cells(r).forEach((c) => inline(c, tr.appendChild(el("td")))); });
        continue;
      }
      if (rows.length === 1 && /^#{1,6}\s+/.test(rows[0])) { inline(rows[0].replace(/^#+\s*/, ""), into.appendChild(el("p", "h"))); continue; }
      const lines = block.split("\n"), bullets = lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l));
      const holder = bullets ? el("ul") : el("p");
      (bullets ? lines : [lines.join(" ")]).forEach((line) => {
        const target = bullets ? holder.appendChild(el("li")) : holder;
        line.replace(/^\s*([-*•]|\d+[.)])\s+/, bullets ? "" : "$&").split(/(\*\*[^*]+\*\*)/).forEach((part) => {
          if (/^\*\*[^*]+\*\*$/.test(part)) target.appendChild(el("b", null, part.slice(2, -2))); else if (part) target.appendChild(document.createTextNode(part.replace(/^#+\s*/, "")));
        });
      });
      into.appendChild(holder);
    }
  }
  const modelName = (m) => String(m || "").split("|").pop().split("/").pop() || "a free model";
  function setMore() { more.href = "hive-app" + (first ? "?from=door&ask=" + encodeURIComponent(first) : ""); }
  async function ask(q) {
    busy = true; btn.disabled = true; btn.textContent = "Thinking…"; out.hidden = false; go.hidden = !msgs.length; // the buttons wait for a first answer
    const turn = log.appendChild(el("div", "turn")); turn.appendChild(el("p", "q", q));
    const a = turn.appendChild(el("div", "a")), wait = a.appendChild(el("p", "wait", "AutoFaber is choosing a model and thinking…"));
    msgs.push({ role: "user", text: q });
    try {
      const r = await fetch("/api/hive/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "auto|best", door: true, messages: msgs.slice(-8) }) });
      const j = await r.json().catch(() => ({}));
      wait.remove();
      if (!r.ok || !j.text) {
        msgs.pop();
        const why = r.status === 429 ? "The bench is full for today. The free models rest until tomorrow; everything else in the workshop is open." : "AutoFaber couldn't answer just now. Try again in a moment.";
        a.appendChild(el("p", "err", why)); return;
      }
      msgs.push({ role: "assistant", text: j.text }); render(j.text, a);
      try { fetch("/api/count", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: "frontdoor", action: "chat" }), keepalive: true }).catch(() => {}); } catch (e) {} /* a daily total only (src/count.js) */
      a.appendChild(el("p", "by", "Answered by " + modelName(j.model) + ". AutoFaber picks a model for each question, and says which one it picked."));
    } catch (e) {
      wait.remove(); msgs.pop(); a.appendChild(el("p", "err", "Couldn't reach AutoFaber. Check your connection and try again."));
    } finally {
      busy = false; btn.disabled = false; btn.textContent = msgs.length ? "Ask again" : "Ask"; go.hidden = !msgs.length; setMore();
      turn.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault(); const q = box.value.trim(); if (!q || busy) { box.focus(); return; }
    if (!first) first = q; box.value = ""; ask(q.slice(0, 2000));
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  clear.addEventListener("click", () => { msgs.length = 0; first = ""; log.replaceChildren(); out.hidden = true; btn.textContent = "Ask"; setMore(); box.focus(); });
})();
