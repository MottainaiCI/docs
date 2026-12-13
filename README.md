# Mottainai CI documentation

The site uses Hugo. On Linux (amd64 or arm64), run `make deps` once to install the pinned Hugo binary into `.tools/`. If you already have Hugo installed, pass `HUGO=hugo` to the Make targets.

- `make serve` starts the live preview at <http://127.0.0.1:8000/docs/>.
- `make serve DOCS_ADDRESS=127.0.0.1:8080` changes the preview address.
- `make build` validates internal Markdown links and builds the site in `public/`.

Markdown guides live in `docs/`. Site navigation is configured in `hugo.toml`, and layouts and assets live in `layouts/` and `static/`.
