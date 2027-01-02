#!/usr/bin/env bash
# מעתיק את קבצי האפליקציה משורש הריפו ל-native/www — מקור אמת אחד, בלי fork.
# sw.js לא מועתק: ב-iOS אין Service Worker (הקבצים ארוזים, Guideline 2.5.2).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WWW="$ROOT/native/www"
rm -rf "$WWW" && mkdir -p "$WWW"
cp "$ROOT"/*.js "$ROOT"/index.html "$ROOT"/style.css "$ROOT"/design-apple.css "$ROOT"/manifest.json "$ROOT"/version.json "$ROOT"/icon-*.png "$WWW"/
rm -f "$WWW/sw.js"
cp -R "$ROOT/vendor" "$ROOT/img" "$WWW"/
# שום קוד JS מרוחק — כשל בנייה אם מישהו הוסיף <script src="http...">
if grep -RInE "<script[^>]+src=\"https?://|\.src *= *'https?://[^']+\.js'" "$WWW"/*.html "$WWW"/*.js; then
  echo "✗ נמצא קוד JS שנטען מהרשת — אסור באפליקציית iOS (2.5.2)"; exit 1
fi
echo "✓ www: $(find "$WWW" -type f | wc -l) קבצים"
