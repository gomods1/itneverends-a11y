#!/bin/sh
# Builds dist/itneverends-a11y-<version>.zip from the committed files that players need.
v=$(sed -n 's/.*screen reader support\. \(v[0-9.]*\).*/\1/p' a11y.js | head -1)
mkdir -p dist
git archive --format=zip --prefix="itneverends-a11y/" -o "dist/itneverends-a11y-$v.zip" HEAD Install.cmd Uninstall.cmd install.ps1 a11y.js games.js cues README.md && echo "dist/itneverends-a11y-$v.zip"
