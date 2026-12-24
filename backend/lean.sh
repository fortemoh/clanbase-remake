#!/bin/sh
# Prints the settings for the lighter way of running the site (README, "Staying within the free plan"): wrangler.toml
# with LEAN on, and without the worker in front of the files
cd "$(dirname "$0")" && sed -e '/^  "\/data\/\*"/s/.*\]/]/' -e 's/^\[vars\]$/[vars]\nLEAN = "1"/' wrangler.toml
