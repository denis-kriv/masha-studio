SHELL := /bin/zsh
.DEFAULT_GOAL := install
.PHONY: install install-core speech voice start open backup data build test

install install-core speech voice:
	@/bin/zsh scripts/install.zsh "$@"

start:
	@/bin/zsh scripts/manage.zsh start

open backup data:
	@/bin/zsh scripts/manage.zsh "$@"

build:
	@npm run build

test:
	@/bin/zsh scripts/manage.zsh test
