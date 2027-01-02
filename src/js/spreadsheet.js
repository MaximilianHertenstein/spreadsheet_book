(async () => {
  if (document.readyState === "loading") await new Promise(r => document.addEventListener("DOMContentLoaded", r, { once: true }));
  const load = src => new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const s = document.createElement("script");
    s.onload = res; s.onerror = () => rej(new Error("Script: " + src));
    s.src = src; document.head.append(s);
  });

  const els = document.querySelectorAll(".ods-table[data-file]:not([data-initialized])");
  if (!els.length) return;

  try {
    await Promise.all([
      load("https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js"),
      load("https://cdn.jsdelivr.net/npm/handsontable@18.1.0/dist/handsontable.min.js"),
      load("https://cdn.jsdelivr.net/npm/hyperformula@4.0.0/dist/hyperformula.full.min.js")
        .then(() => load("https://cdn.jsdelivr.net/npm/hyperformula@4.0.0/dist/languages/deDE.js")),
    ]);
    HyperFormula.registerLanguage("deDE", HyperFormula.languages.deDE);
  } catch (e) { return els.forEach(el => el.textContent = "Ladefehler: " + e.message); }

  // Nur Formelteile übersetzen, Texte in Anführungszeichen unverändert lassen.
  const norm = f => "=" + f.split('"').map((part, i) => {
    if (i % 2) return part;
    return part
      .replace(/[\[\]]/g, "").replace(/:\./g, ":")
      .replace(/(^|[^\w$])\.(\$?[A-Z]{1,3}\$?\d+)/gi, "$1$2")
      .replace(/'([^']+)'\.(\$?[A-Z]{1,3}\$?\d+)/g, "'$1'!$2")
      .replace(/([\w$\u00C0-\u00FF]+)\.(\$?[A-Z]{1,3}\$?\d+)/g, "$1!$2")
      .replace(/[A-Z][\w.]*?(?=\()/gi, n => HyperFormula.languages.deDE.functions[n.toUpperCase()] || n)
      .replace(/,/g, ";");
  }).join('"');

  const numbers = new Intl.NumberFormat("de-DE", { useGrouping: false, maximumFractionDigits: 10 });
  const fmt = v => v == null ? "" : typeof v == "boolean" ? (v ? "WAHR" : "FALSCH")
    : typeof v == "number" ? numbers.format(v)
    : v instanceof Date ? v.toLocaleDateString("de-DE") : v;

  const toVal = s => {
    const t = s.trim();
    if (/^(wahr|falsch)$/i.test(t)) return t.toLowerCase() === "wahr";
    const m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
    if (m) {
      const year = m[3].length === 2 ? +m[3] + 2000 : +m[3];
      const date = new Date(year, m[2] - 1, +m[1]);
      return date.getFullYear() === year && date.getMonth() === m[2] - 1 && date.getDate() === +m[1] ? date : s;
    }
    // 1.000 ist tausend, 0.125 bleibt eine Kommazahl.
    const isGerman = t.includes(",") || /^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(t);
    const n = isGerman ? t.replace(/\./g, "").replace(",", ".") : t;
    return n !== "" && !isNaN(n) ? +n : s;
  };

  for (const el of els) {
    el.dataset.initialized = "true";
    const fb = document.createElement("div");
    fb.className = "ods-formula-bar is-placeholder";
    fb.setAttribute("role", "group");
    fb.setAttribute("aria-label", "Formelanzeige");
    fb.textContent = "Zelle wählen …";
    const box = document.createElement("div");
    el.replaceChildren(fb, box);
    try {
      const res = await fetch(el.dataset.file);
      if (!res.ok) throw new Error("HTTP " + res.status + " " + el.dataset.file);
      const wb = XLSX.read(await res.arrayBuffer(), { cellFormula: true, cellDates: true });
      const name = el.dataset.sheet || wb.SheetNames[0];
      const ws = wb.Sheets[name], R = XLSX.utils.decode_range(ws["!ref"] || "A1");
      const data = Array.from({ length: R.e.r - R.s.r + 1 }, (_, i) =>
        Array.from({ length: R.e.c - R.s.c + 1 }, (_, j) => {
          const c = ws[XLSX.utils.encode_cell({ r: R.s.r + i, c: R.s.c + j })];
          if (c?.f) return norm(c.f);
          // SheetJS liefert Mitternacht in UTC, HyperFormula rechnet mit der Ortszeit.
          return c?.v instanceof Date ? new Date(c.v.getUTCFullYear(), c.v.getUTCMonth(), c.v.getUTCDate()) : c?.v ?? null;
        }));

      function showFormula() {
        const selected = this.getSelectedLast();
        if (!selected) return;
        const [r, c] = selected;
        fb.classList.remove("is-placeholder");
        fb.textContent = fmt(this.getSourceDataAtCell(r, c));
      }

      const engine = HyperFormula.buildEmpty({ licenseKey: "internal-use-in-handsontable", language: "deDE", functionArgSeparator: ";", decimalSeparator: "," });
      // Formeln liefern ein Datum als Zahl.
      const show = (row, col, v) => {
        if (typeof v != "number" || engine.getCellValueDetailedType({ sheet: engine.getSheetId(name), row, col }) != "NUMBER_DATE") return fmt(v);
        const { year, month, day } = engine.numberToDate(v);
        return `${day}.${month}.${year}`;
      };

      const hot = new Handsontable(box, {
        data, rowHeaders: true, colHeaders: true, stretchH: "all", height: "auto",
        outsideClickDeselects: false,
        theme: "ht-theme-main",
        licenseKey: "non-commercial-and-evaluation",
        formulas: { engine, sheetName: name },
        beforeChange: cs => cs?.forEach(c => { if (typeof c[3] == "string") c[3] = toVal(c[3]); }),
        renderer(...a) { Handsontable.renderers.TextRenderer.apply(this, a); const f = show(a[2], a[3], a[5]); if (f !== a[5]) a[1].textContent = f; },
        afterSelectionEnd: showFormula,
        afterChange: showFormula,
      });
      if (el.dataset.select) {
        const { r, c } = XLSX.utils.decode_cell(el.dataset.select);
        hot.selectCell(r - R.s.r, c - R.s.c);
      }
    } catch (e) { el.textContent = "Fehler beim Laden: " + e.message; }
  }
})();
