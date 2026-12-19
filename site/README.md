# Documentation site

The documentation site, built with [Starlight](https://starlight.astro.build).
English pages live in `src/content/docs/`, Simplified Chinese in
`src/content/docs/zh-cn/` with the same paths. A missing translation falls back
to English.

    npm install
    npm run dev      # http://localhost:4321
    npm run build    # static site in dist/
