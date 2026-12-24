#!/usr/bin/env python3
"""Adapt GLib list comparators to WebAssembly's strict function signatures."""
from pathlib import Path
import sys

root = Path(sys.argv[1] if len(sys.argv) > 1 else "/glib")
for stem, typename in (("slist", "GSList"), ("list", "GList")):
    path = root / "glib" / ("g" + stem + ".c")
    source = path.read_text()
    prefix = "g_" + stem
    marker = "static " + typename + "*\n" + prefix + "_insert_sorted_real ("
    adapter = """static gint
argondash_compare_with_data (gconstpointer a, gconstpointer b, gpointer data)
{
  return (*(GCompareFunc *) data) (a, b);
}

"""
    if source.count(marker) != 1:
        raise SystemExit(f"Unexpected GLib {stem} insertion point")
    source = source.replace(marker, adapter + marker, 1)
    replacements = (
        (f"return {prefix}_insert_sorted_real (list, data, (GFunc) func, NULL);",
         f"g_return_val_if_fail (func != NULL, list);\n  return {prefix}_insert_sorted_real (list, data, (GFunc) argondash_compare_with_data, &func);"),
        (f"return {prefix}_sort_real (list, (GFunc) compare_func, NULL);",
         f"g_return_val_if_fail (compare_func != NULL, list);\n  return {prefix}_sort_real (list, (GFunc) argondash_compare_with_data, &compare_func);"),
    )
    for old, new in replacements:
        if source.count(old) != 1:
            raise SystemExit(f"Unexpected GLib {stem} comparator: {old}")
        source = source.replace(old, new, 1)
    path.write_text(source)
