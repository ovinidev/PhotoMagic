import type { OriginalIndex } from '@shared/files'
import { photoFile } from '@shared/share'

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string)

const saveToPhotos = 'Toque e segure a imagem e escolha a opção de salvar no app Fotos.'

function phonePage({ heading, title = heading, subtitle, content, footer }: { heading: string; title?: string; subtitle: string; content: string; footer?: string }): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f7f4ef">
<title>${title} | Foto Mágica</title>
<style>
  :root { color-scheme: light; background: #f7f4ef; color: #211e1a; font-family: system-ui, sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 18px 40px; }
  main, footer { max-width: 1040px; margin-inline: auto; }
  header { border-bottom: 1px solid #d8cfc3; padding-bottom: 20px; margin-bottom: 16px; }
  h1, h2, p, figure, ul { margin: 0; }
  h1, h2 { font-family: Georgia, serif; font-weight: 400; }
  h1 { margin-top: 6px; font-size: clamp(36px, 6vw, 58px); line-height: 1.04; overflow-wrap: anywhere; }
  h2 { font-size: 26px; }
  .brand { font-size: 12px; font-weight: 750; letter-spacing: .17em; text-transform: uppercase; }
  .sub, .help, .empty { color: #574e44; font-size: 14px; line-height: 1.5; }
  .sub { margin-top: 10px; }
  .help { border-left: 2px solid #968674; padding-left: 12px; margin: 0 0 20px; }
  .round-grid, .gallery-grid { display: grid; gap: 14px; }
  .gallery-grid { list-style: none; padding: 0; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .gallery-section { display: grid; gap: 10px; margin-bottom: 22px; }
  .photo-card { min-width: 0; background: #fffdf9; border: 1px solid #d8cfc3; border-radius: 16px; padding: 8px; }
  img { display: block; width: 100%; border-radius: 9px; background: #e9e1d5; }
  .original { max-height: min(520px, 56vh); object-fit: contain; }
  .round-actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 8px 0 0 6px; }
  .round-actions > span { font-size: 15px; font-weight: 650; }
  a { color: inherit; }
  a:focus-visible { outline: 2px solid #211e1a; outline-offset: 2px; }
  .dl, .thumb { display: flex; align-items: center; justify-content: center; min-height: 44px; text-align: center; font-weight: 650; }
  .dl { border-radius: 9px; background: #211e1a; color: #fffdf9; padding: 8px 13px; font-size: 14px; text-decoration: none; }
  .thumb { flex-direction: column; gap: 4px; font-size: 14px; padding-bottom: 6px; }
  .gallery-grid .dl { font-size: 13px; padding-inline: 3px; }
  .credit { margin-top: 28px; padding-top: 16px; border-top: 1px solid #d8cfc3; color: #574e44; font-size: 12px; line-height: 1.5; text-align: center; }
  @media (min-width: 720px) {
    body { padding: 42px 26px; }
    .round-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .gallery-grid { gap: 14px; }
  }
</style>
</head>
<body>
<main>
<header>
<p class="brand">Foto Mágica</p>
<h1>${heading}</h1>
${subtitle ? `<p class="sub">${subtitle}</p>` : ''}
</header>
${content}
</main>${footer ? `\n<footer class="credit">${escapeHtml(footer)}</footer>` : ''}
</body>
</html>`
}

const photoCount = (count: number) => (count === 1 ? '1 foto' : `${count} fotos`)

const saveHint = (open = false) => `<p class="help"><strong>No iPhone:</strong> ${open ? 'Abra a foto. ' : ''}${saveToPhotos}</p>`

/**
 * The guest's phone page: the round's three photos, each cut as its slot shows it on the montage
 * (its framed copy in `Fotos/`, else the original; never the template), each
 * with its own big download button. pt-BR, no script, no external asset.
 */
export function sharePage(token: string, fileName: string, indexes: readonly OriginalIndex[]): string {
  const base = escapeHtml(fileName.replace(/\.jpg$/, ''))
  const items = indexes
    .map((index) => {
      const src = `/p/${token}/${photoFile(index)}`
      return `<figure class="photo-card">
<img class="original" src="${src}" alt="Foto ${index}" loading="${index === indexes[0] ? 'eager' : 'lazy'}">
<figcaption class="round-actions">
<span>Foto ${index}</span>
<a class="dl" href="${src}" download="foto-magica-${base}-${index}.jpg" aria-label="Baixar JPG da foto ${index}">Baixar JPG</a>
</figcaption>
</figure>`
    })
    .join('\n')
  const content = items ? `${saveHint()}<div class="round-grid">${items}</div>` : '<p class="empty">As fotos desta rodada não estão disponíveis.</p>'
  return phonePage({ heading: 'Fotos da rodada', subtitle: items ? photoCount(indexes.length) : '', content, footer: 'Feito por @ovinidev' })
}

/** Styled 404 page for expired or unknown round links, matching the photo page look. */
export function notFoundPage(): string {
  return phonePage({
    heading: 'Link expirado',
    subtitle: '',
    content: '<p class="empty">Este link expirou. Peça a foto ao anfitrião da festa.</p>',
    footer: 'Feito por @ovinidev',
  })
}
