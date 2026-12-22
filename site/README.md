# Documentation site

The source of [captain.udp.re](https://captain.udp.re), built with
[Starlight](https://starlight.astro.build).

```sh
npm install
npm run dev      # preview at http://localhost:4321
npm run build    # write the static site to dist/
```

| Path | Contents |
|---|---|
| `src/content/docs/` | English pages |
| `src/content/docs/zh-cn/` | Simplified Chinese pages, at the same paths |
| `src/data/models.ts` | The data behind the model tables |
| `astro.config.mjs` | The sidebar |

Change both languages together. A page without a translation is shown in English.
