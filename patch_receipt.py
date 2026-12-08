import pathlib

p = pathlib.Path("public/offline-core.js")
t = p.read_text()

# 1. variant header text, without touching the STR blocks
anchor = 'var T = STR[lang];'
assert anchor in t
t = t.replace(anchor, anchor + '\n    var variantHead = lang === "ar" ? "المقاس/اللون" : "Size/Colour";', 1)

# 2. three-column header row
old_hdr = '"</th><th>" + T.amountHead + "</th></tr>" + rows'
assert old_hdr in t
t = t.replace(old_hdr, '"</th><th>" + variantHead + "</th><th>" + T.amountHead + "</th></tr>" + rows', 1)

# 3. the item row: name and meta in one cell, size/colour in its own column
old_row = '''      var label = esc(l.name) + (variantNote ? '<br /><small class="r-variant">' + variantNote + "</small>" : "");
      var meta = T.qty + " " + esc(l.qty) + " × " + M(l.price) + (Number(l.discount) > 0 ? " · " + T.itemDiscount + " " + M(l.discount) : "");
      rows += '<tr><td class="r-cell-item"><b>' + label + "</b><br /><small>" + meta + '</small></td><td class="r-cell-amt">' + M(l.price * l.qty) + "</td></tr>";'''
new_row = '''      var code = String(l.code == null ? "" : l.code).trim();
      var meta = (code ? esc(T.code) + " " + esc(code) + " · " : "") + T.qty + " " + esc(l.qty) + " × " + M(l.price) + (Number(l.discount) > 0 ? " · " + T.itemDiscount + " " + M(l.discount) : "");
      rows += '<tr><td class="r-cell-item"><b>' + esc(l.name) + "</b><br /><small>" + meta + '</small></td><td class="r-cell-var">' + (variantNote || "—") + '</td><td class="r-cell-amt">' + M(l.price * l.qty) + "</td></tr>";'''
assert old_row in t
t = t.replace(old_row, new_row, 1)

p.write_text(t)
print("offline receipt row ported")
