# SMOTI Iluminação Pública — Quaraí/RS

Sistema web PWA offline-first para o Setor de Iluminação Pública da **SMOTI (Secretaria de Obras, Transportes e Infraestrutura)** de Quaraí/RS.

## Arquitetura
- **Backend**: `src/server.js` (Express + JWT + CORS) e `src/db.js` (PostgreSQL via `DATABASE_URL` no Render.com; fallback local em `data/db.json`).
- **Frontend PWA**: `public/index.html`, `public/styles.css`, `public/app.js`, `public/offline-sync.js`, `public/sw.js`, `public/manifest.json`.
- **Mapa**: Leaflet + OpenStreetMap centrado em Quaraí/RS (`-30.3872, -56.4514`).

## Perfis de Acesso (senha padrão: `smoti2026`)
- `chefe` (Chefe de Setor) e `adjunto` (Secretário Adjunto): mapeiam postes, prédios da prefeitura e casas da população; abrem e acompanham chamados.
- `tecnico1` / `tecnico2` (Técnicos): iniciam atendimento (enviando GPS) e concluem chamados com foto do local consertado e lista de materiais usados.

## Deploy no Render.com
Usar `render.yaml` na raiz (Web Service Node + PostgreSQL gratuito).
