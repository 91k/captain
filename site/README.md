# Documentation site

The source of [captain.udp.re](https://captain.udp.re), built with
[Fumadocs](https://fumadocs.dev) on Next.js and exported as static files.

```sh
npm install
npm run dev      # preview at http://localhost:3000
npm run build    # write the static site to out/
```

| Path | Contents |
|---|---|
| `content/docs/en/` | English pages |
| `content/docs/zh-cn/` | Simplified Chinese pages, at the same paths |
| `content/docs/*/meta.json` | The sidebar |
| `src/lib/models.ts` | The data behind the model tables |
| `src/app/global.css` | Colors and fonts |

Change both languages together. A page without a translation is shown in English.
