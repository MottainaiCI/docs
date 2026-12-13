HUGO_VERSION := 0.172.0
HUGO ?= .tools/hugo
DOCS_ADDRESS ?= 127.0.0.1:8000
DOCS_HOST = $(word 1,$(subst :, ,$(DOCS_ADDRESS)))
DOCS_PORT = $(word 2,$(subst :, ,$(DOCS_ADDRESS)))

.DEFAULT_GOAL := all

.PHONY: all build deps serve

all:
	@echo "Available commands:"
	@echo "build       Build and validate the site"
	@echo "deps        Install Hugo locally"
	@echo "serve       Preview the site locally"

serve:
	"$(HUGO)" server --bind "$(DOCS_HOST)" --port "$(DOCS_PORT)" --baseURL "http://$(DOCS_ADDRESS)/docs/" --appendPort=false --renderToMemory

build:
	"$(HUGO)" build --panicOnWarning --cleanDestinationDir

deps:
	sh scripts/install-hugo.sh "$(HUGO_VERSION)" .tools
