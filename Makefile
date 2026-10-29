.PHONY: build build-prod

build:
	bun build src/e.ts --outdir dist --target browser --format esm

build-prod:
	bun build src/e.ts --outdir dist --target browser --format esm \
		--drop=assert --drop=logInfo --drop=logGroup --drop=logGroupEnd --minify
