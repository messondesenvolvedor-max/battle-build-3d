# BATTLE BUILD 3D

Jogo 3D de construção e tiro no navegador, inspirado em Fortnite. Feito com **Three.js**, mundo infinito em chunks, multiplayer em tempo real com **Node.js + Socket.IO** e **controles de toque completos para celular**.

## Como rodar

### Opção 1 — Com servidor multiplayer (recomendado)

Precisa do [Node.js 18+](https://nodejs.org).

```bash
cd battle-build-3d
npm install
npm start
```

Abra **http://localhost:3000** no navegador. O terminal mostra também o endereço para o celular.

Variáveis opcionais:

```bash
PORT=8080 npm start     # outra porta
BOTS=0 npm start        # sem bots (só jogadores reais)
BOTS=8 npm start        # mais bots (máx. 16)
```

No Windows (PowerShell): `$env:PORT=8080; npm start`.

### Opção 2 — Sem Node.js (modo offline com bots)

Os módulos ES não funcionam abrindo o arquivo direto (`file://`); sirva a pasta por HTTP:

```bash
cd battle-build-3d
python3 -m http.server 8000     # ou: npx serve
```

Abra **http://localhost:8000**. Sem servidor Socket.IO o jogo roda sozinho no navegador, com 5 bots (a mesma simulação do servidor roda localmente). O texto na tela inicial indica "modo offline".

> O Three.js é carregado do CDN (jsdelivr), então a primeira abertura precisa de internet. Para usar 100% offline, baixe `three.module.js` (versão 0.160.0) para a pasta e troque o endereço no `<script type="importmap">` do `index.html`.

## Jogar no celular

1. Rode `npm start` no computador (ele e o celular na **mesma rede Wi-Fi**).
2. No celular, abra o endereço **"No celular (Wi-Fi)"** que aparece no terminal, por exemplo `http://192.168.0.10:3000`.
3. Toque em **JOGAR**. Use o celular na horizontal; o botão de tela cheia (⛶) ajuda.
4. Se não abrir, libere a porta no firewall do computador.

Dica: no iPhone, "Compartilhar → Adicionar à Tela de Início" abre o jogo em tela cheia.

### Controles de toque

| Ação | Como |
|---|---|
| Mover | Segure no **lado esquerdo** e arraste (joystick aparece onde você tocou). Empurre até o fim para correr |
| Olhar | Arraste no **lado direito** |
| Atirar | **ATIRAR** (arrastar o dedo nele também gira a câmera) |
| Pular / Mirar / Recarregar | **PULAR**, **MIRAR** (liga/desliga), **RECARR.** |
| Interagir | **USAR** (coletar recursos, abrir caixas de suprimento, entrar em torres) |
| Trocar arma | Toque nos números do inventário (1–7) |
| Construir | **CONSTR.** liga/desliga. No modo construção: **ATIRAR** coloca, **DEMOLIR**, **GIRAR**, **EDITAR**, **MATERIAL**, setas ◀ ▶ trocam a peça, ou toque na peça no painel |
| Menu | ☰ (ajustes, tamanho dos botões, qualidade) |

## Controles de computador

| Tecla / mouse | Ação |
|---|---|
| W A S D | Mover |
| Shift | Correr |
| Espaço | Pular |
| Mouse | Câmera (clique na tela para capturar o mouse) |
| Botão esquerdo | Atirar / colocar peça |
| Botão direito | Mirar / demolir (no modo construção) |
| R | Recarregar / girar peça (no modo construção) |
| E | Interagir |
| B | Abrir/fechar modo construção |
| 1 a 7 | 1 Pistola · 2 Rifle · 3 Escopeta · 4 Sniper · 5 Construção · 6 SMG · 7 Lançador |
| Z / X | Peça anterior / próxima |
| C | Trocar material (madeira, pedra, metal) |
| G | Editar peça (porta/janela) |
| T ou Enter | Chat |
| Tab | Placar |
| Esc | Pausa / ajustes |

## Como jogar

- **Vida 100.** Escudo absorve dano antes. Zerou a vida, você é eliminado e reaparece em 4 s (2,5 s de proteção).
- **Materiais:** chegue perto de uma árvore (madeira) ou pedra (pedra) e use **E / USAR** para coletar; eles regeneram com o tempo. As **caixas de suprimento** dão escudo, vida, metal e munição.
- **Construir:** parede, piso, rampa, escada, telhado, torre e plataforma. Tudo encaixa numa grade de 4 m; a prévia fica azul quando pode colocar e vermelha quando não. Dá para andar em cima de tudo.
- **Armas:** pistola, rifle de assalto, escopeta, sniper (mire para usar a luneta), submetralhadora e lançador de projéteis com explosão. Tiros também danificam construções.

## Parâmetros de URL

- `?bots=N` — quantidade de bots no modo offline (ex.: `?bots=10`, `?bots=0`).
- `?server=http://IP:PORTA` — conecta a um servidor em outro endereço (útil se o jogo for hospedado em um lugar e o servidor em outro).

## Estrutura

| Arquivo | Função |
|---|---|
| `index.html` / `style.css` | Telas, HUD e layout (PC e celular) |
| `main.js` | Orquestra tudo: renderer, loop, ações, rede |
| `player.js` | Personagem, animação, câmera em 3ª pessoa, jogadores remotos |
| `world.js` | Mundo infinito em chunks, árvores, céu, luz e sombras |
| `building.js` | Sistema de construção (prévia, grade, peças instanciadas) |
| `weapons.js` | Modelos, munição, recarga, efeitos, projéteis |
| `controls.js` | Teclado, mouse e toque (joystick, botões) |
| `interface.js` | HUD, menus, chat, som sintetizado |
| `multiplayer.js` | Conexão Socket.IO ou simulação local (offline) |
| `shared.js` | Regras compartilhadas: física, peças, armas |
| `sim.js` | Simulação autoritativa (tiro, dano, construção, bots) |
| `server.js` | Servidor Node.js + Socket.IO |

`shared.js` e `sim.js` rodam **tanto no servidor quanto no navegador (modo offline)**, então as regras são idênticas nos dois casos.

## Multiplayer

O servidor é autoritativo: ele valida os tiros (dispersão, alcance, queda de dano, cabeça), o dano, os custos e limites de construção, a coleta de materiais, o chat (sanitizado) e o movimento (teleporte é corrigido). O cliente envia seu estado a 20 Hz e recebe snapshots a 15 Hz, com suavização dos jogadores remotos.

## Limitações conhecidas

- A munição é controlada pelo cliente (o servidor não a valida).
- Árvores e pedras não bloqueiam tiros.
- Sem compensação de latência; uma sala única, até 32 jogadores.
- A tela cheia e o travamento de orientação dependem do navegador; o iPhone não oferece tela cheia nativa (use "Adicionar à Tela de Início").
- Se o FPS cair, a qualidade gráfica reduz sozinha (Ajustes → Qualidade para fixar).
