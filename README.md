# SMOTI Iluminação Pública — Quaraí/RS

Sistema de mapeamento sistemático (postes, prédios da prefeitura e casas da população), controle de chamados elétricos, rastreio de técnicos em atendimento, anexo de fotos e lista de materiais usados, com funcionamento **offline-first (PWA)** e sincronização automática.

## Rodar localmente
```bash
npm install
npm start
```
Acesse `http://localhost:3000`.

Ao iniciar um banco novo, defina `SMOTI_BOOTSTRAP_PASSWORD` com uma senha escolhida para a conta `chefe`. Em ambiente local, essa mesma senha inicial também é usada nas contas de demonstração `adjunto`, `tecnico1` e `tecnico2`. Produção começa apenas com `chefe` e exige `JWT_SECRET`. Instalações com usuários cadastrados continuam usando as credenciais existentes.
