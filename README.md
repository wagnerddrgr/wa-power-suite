# WA Power Suite — Extensão Chrome e Firefox para WhatsApp Web

**Versão:** `1.0.16`

Extensão para **Google Chrome** (e navegadores Chromium como Edge e Brave) e **Mozilla Firefox 128+** (Manifest V3) que adiciona recursos avançados de **privacidade**, **gravação silenciosa de chamadas**, **customizações**, **botões adicionais**, **inteligência artificial**, **exportação de dados** e **atualização fora da loja** diretamente no WhatsApp Web.

A interface acompanha automaticamente o **tema claro ou escuro** do WhatsApp Web — incluindo ícones nativos, Popup, Painel Lateral (Side Panel no Chrome / Sidebar no Firefox) e janelas internas (modais e drawers).

> **Como instalar:** siga o passo a passo completo na seção [Instalação](#instalação) abaixo e baixe o pacote mais recente na página de [Releases](https://github.com/wagnerddrgr/wa-power-suite/releases/latest) (`.zip` para Chrome/Edge/Brave ou `.xpi` para Firefox 128+). Se preferir um guia ilustrado offline, **baixe** o arquivo `COMO-INSTALAR.html` dos anexos da release e abra-o no navegador (no GitHub, clicar em `.html` exibe o código-fonte).

---

## Recursos

### Compatibilidade Multi-navegador (Chrome & Firefox 128+)
- Suporte completo ao **Google Chrome** (e Edge/Brave) e **Mozilla Firefox 128+** com Manifest V3.
- **Painel Lateral nativo**: utiliza o *Side Panel* no Chrome e a *Sidebar* nativa (`sidebar_action`) no Firefox (com fallback para janela flutuante ou aba caso acionado sem gesto direto do usuário).
- **Verificação de permissão no Firefox MV3**: exibe um aviso no topo do popup com botão **Permitir no WhatsApp Web** caso o acesso ao site ainda não tenha sido concedido.
- **Notificações adaptadas por navegador**: respeita as opções nativas do Chrome e do Firefox para evitar falhas de exibição.

---

### Privacidade (14 recursos)
- **Recuperar mensagens apagadas pelo remetente** (texto, voz, áudio, imagem e vídeo):
  - Armazenamento local em Cofre (`IndexedDB`) e aviso **inline** direto na conversa sobre a mensagem apagada.
  - Botões para **reproduzir áudio/vídeo**, **exibir imagem** e **baixar a mídia** tanto no Cofre quanto diretamente na conversa.
  - Captura automática e silenciosa de áudios assim que chegam, garantindo recuperação mesmo sem interação prévia.
  - Recuperação em **qualidade original** (descriptografia direta da mídia real, evitando prévias borradas e validando o formato para não confundir miniaturas JPEG com arquivos de vídeo `.mp4`).
  - Identificação clara da **origem do item apagado**: mostra selo e linha indicando se veio de **Status (Stories)**, **Grupo** (com o remetente), **Canal** ou **Conversa privada** (com nome e telefone quando disponíveis).
  - Contador (**badge**) inteligente no ícone do Cofre que mostra **apenas itens novos (não visualizados)** e desconta em tempo real conforme você visualiza no Cofre ou abre/reproduz a mídia inline, com filtro **Novas** e opção **Marcar tudo como visto**.
- **Desfocar nomes dos contatos** (revela ao passar o mouse).
- **Desfocar fotos dos contatos** (revela ao passar o mouse).
- **Desfocar mensagens recentes** na lista lateral de conversas (revela ao passar o mouse).
- **Desfocar mensagens das conversas** abertas (revela ao passar o mouse).
- **Desfocar campo de composição de mensagens** (revela ao passar o mouse ou focar).
- **Esconder status de digitação**.
- **Esconder status de gravação**.
- **Visualizar Status sem informar o usuário**.
- **Reproduzir mensagens de áudio em privado** (bloqueia o envio da confirmação de reprodução).
- **Desativar confirmações de leitura** (mantendo o botão manual para marcar como lida).
- **Esconder Status Online** (Modo Invisível).
- **Desativar chamadas de áudio e vídeo** no WhatsApp Web.
- **Ocultar contagem de não lidas** no título da aba do navegador.

---

### Gravação Silenciosa de Chamadas (Voz e Vídeo)
- **100% local e silenciosa**: nenhum aviso, som ou sinalização é enviado para a outra parte.
- **Gravação automática ou sob demanda**: **barra flutuante móvel** (arraste para qualquer lugar da tela — a posição fica salva automaticamente), exibindo tempo e tamanho gravado em tempo real, com botão **×** para ocultar manualmente e fechamento automático confiável ao encerrar a chamada (inclusive no **Firefox**), além dos botões **"● Gravar chamada agora"** e **"📌 Barra flutuante"** dentro do modal de Gravações.
- **Suporte a voz e vídeo**: compõe automaticamente a **câmera remota em tela cheia** com a **câmera local em miniatura (PiP) no canto inferior direito** (mesmo quando a câmera remota aparece via `<video>` ou `<canvas>` ou entra no meio da chamada) e captura **áudio local (microfone) + áudio remoto em qualquer dispositivo de saída** (fones de ouvido, Bluetooth, USB, caixas de som) via interceptação passiva de WebRTC e Web Audio API.
- **Salvamento local 100% compatível com WhatsApp (`.mp3` para voz / `.mp4` para vídeo)**: chamadas somente de áudio são salvas em **MP3 (`audio/mpeg`)** com cabeçalho LAME Info/Xing exato (reconhecidas diretamente como mídia de áudio pelo WhatsApp); chamadas de vídeo são salvas em **MP4 ISO padrão não-fragmentado com FastStart** (`moov` no início, vídeo **H.264 `avc1`** em **bitrate variável VBR** otimizado para arquivos leves + áudio **AAC-LC `mp4a.40.2`**) usando WebCodecs + `mp4-muxer` e codificação AAC-LC híbrida (nativa no Windows/macOS e em WebAssembly no Linux/Firefox), garantindo envio e reprodução direta como mídia no WhatsApp.
- **Modo leve adaptativo durante a chamada (otimizado para PCs mais modestos, ex.: Core i3)**: durante a ligação o áudio é capturado nativamente em Opus sem callbacks pesados de JavaScript (com conversão pós-chamada para `.mp3` ou AAC-LC no `.mp4`); o vídeo é composto sob demanda com agendamento cooperativo sem efeitos gráficos pesados nem decodificadores `<video>` duplicados, com **perfil econômico automático** (`640×360` a `10 FPS` em CPUs com até 8 threads), opção **Ultra Econômico** (`512×288` a `8 FPS`) e **Padrão** (`960×540` a `15 FPS`) selecionáveis nas configurações.
- **Indicador de progresso em tempo real**: durante a codificação pós-chamada, uma barra de progresso flutuante (e também dentro do modal de Gravações) exibe a etapa atual e a porcentagem (`0%` a `100%`) até o arquivo ficar pronto e ser baixado.
- **Biblioteca de Gravações**: modal dedicado com player integrado de áudio/vídeo, duração e opção de baixar ou excluir cada gravação do cofre local.

---

### Customizações (5 recursos)
- **Notificar sobre atividades online** de contatos.
- **Notificar sobre atividades de digitação e gravação**, com histórico recente e som opcional.
- **Evitar pulos na lista de conversas** ao enviar uma mensagem.
- **Manter os resultados da busca** ao responder uma mensagem.
- **Imagem personalizada de fundo da conversa**, via upload local ou URL, com controles de opacidade, desfoque e ajuste.

---

### Botões Adicionais e IA (12 recursos)

**Inline no campo de digitação (seguindo o tema nativo do WhatsApp Web):**
- **Assistente de IA**: janela para redigir, revisar, resumir ou responder mensagens com contexto.
- **Respostas Rápidas**: gerenciamento completo (criar, editar, excluir) e inserção rápida no campo de texto.
- **Curtir (`👍`)**: envia rapidamente uma reação de joinha na conversa aberta.

**Topo da lista de conversas (ao lado do logo "WhatsApp", antes do menu `⋮`):**
- **Iniciar Nova Conversa**: abre conversa diretamente com um número não salvo na agenda.
- **Cofre de Mensagens Apagadas**: acesso rápido ao cofre com badge em tempo real contando apenas itens novos (desconta automaticamente ao visualizar ou abrir/reproduzir a mídia), filtro **Novas** e botão **Marcar tudo como visto**.
- **Gravações de Chamadas**: acesso rápido às gravações de voz e vídeo.
- **Botão verde `⚡ WA` (Configurações)**: abre diretamente o **painel lateral de configurações dentro do próprio WhatsApp Web** (funciona em abas normais, modo App/PWA, Chrome, Brave e Firefox, com captura reforçada de clique), mantendo o acesso também pelo ícone da extensão na barra do navegador.
- **Recarregamento automático e onboarding de IA**: ao instalar ou atualizar a extensão, abas abertas do WhatsApp Web são recarregadas automaticamente; no primeiro acesso (quando ainda não há chave configurada), um assistente rápido oferece configurar a chave gratuita do **Google Gemini** (com link direto para o Google AI Studio).

**Cabeçalho da conversa ativa:**
- **Fixar / Desafixar Conversa**.
- **Marcar Conversa como Lida / Não Lida**.
- **Adicionar Tarefa**: lembretes vinculados à conversa com notificações agendadas.
- **Salvar Contato**: exporta o contato em formato `.vcf` (vCard 3.0) e permite salvar notas privadas locais.
- **Informações da Conversa**: painel lateral (drawer) com resumo, mídia e atalhos da conversa.

**Nas mensagens e no Status:**
- **Transcrever Mensagens de Áudio**: botão direto em áudios e mensagens de voz (com pré-cache automático na chegada do áudio).
- **Traduzir Mensagens**: integrado ao **menu de contexto nativo da mensagem** (clique com o botão direito ou na seta `▾`), alinhado ao visual do WhatsApp Web.
- **Baixar Status**: download direto de imagens e vídeos visualizados nos Status.

**Configuração de IA, Transcrição e Tradução (BYOK):**
- Na aba **Botões & IA** da extensão:
  - **Google Gemini**: chave de API própria com **link direto** para criação no [Google AI Studio](https://aistudio.google.com/apikey) (alimenta Assistente de IA e Transcrição de Áudio).
  - **OpenAI (GPT + Whisper)**: chave de API própria com **link direto** para criação na [OpenAI Platform](https://platform.openai.com/api-keys) (`gpt-4o-mini` configurável + `whisper-1`).
  - **Tradução**: utiliza **Google Translate gratuito** por padrão (sem necessidade de chave) ou o provedor de IA configurado.

---

### Exportação de Dados (CSV UTF-8 BOM, XLSX e JSON)
- **Contatos**: todos os números de contato, contatos salvos com conversa ou números não salvos com conversa.
- **Grupos**: apenas informações dos grupos selecionados ou apenas membros dos grupos selecionados.
- **Etiquetas**: conversas e contatos pertencentes às etiquetas selecionadas.
- **Países**: todos os números ou apenas os países (DDI) selecionados.
- **Mensagens**: todas as mensagens dentro de um período especificado (de todas as conversas ou de uma conversa específica).

---

### Atualizações fora da Loja (Chrome Web Store / Firefox Add-ons)
- Verificação **automática periódica** e **manual** pela aba **Update**, detectando automaticamente o pacote correto para cada navegador (`.zip` no Chrome, `.xpi` no Firefox).
- **Auto-update nativo no Firefox**: o `.xpi` já inclui `browser_specific_settings.gecko.update_url` apontando para o `firefox-updates.json` da última Release (com hash `SHA-256`), atualizando automaticamente em segundo plano no Firefox Developer Edition / Nightly / ESR.
- **Auto-update nativo no Chrome (CRX3 assinado)**: as releases incluem o pacote `.crx` assinado e o manifesto `updates.xml` prontos para distribuição corporativa ou políticas gerenciadas (`ExtensionSettings`).
- Já vem pré-configurada para o repositório oficial **`wagnerddrgr/wa-power-suite`**, com **publicação automática de Releases no GitHub** (anexando `.zip`, `.xpi`, `.crx`, `update.json`, `updates.xml`, `firefox-updates.json` e `COMO-INSTALAR.html`) sempre que alterações são enviadas para a branch `main`.
- Exibe aviso/badge quando uma nova versão estiver disponível, com link direto para baixar o pacote correspondente.

---

## Instalação

### 1. Baixar os arquivos
Acesse a página de [**Releases (última versão)**](https://github.com/wagnerddrgr/wa-power-suite/releases/latest) e baixe o pacote do seu navegador:
- **Google Chrome, Edge e Brave:** `wa-power-suite-vX.Y.Z.zip`
- **Mozilla Firefox 128+:** `wa-power-suite-vX.Y.Z-firefox.xpi`
- **Opcional (offline):** `COMO-INSTALAR.html` — *baixe para o computador e dê duplo clique para abrir o guia ilustrado no navegador (no GitHub ele aparece como código-fonte).*

---

### 2. Google Chrome (também Edge e Brave)
1. **Extraia** o arquivo `wa-power-suite-vX.Y.Z.zip` em uma **pasta fixa** no seu computador (ex.: `Documentos/wa-power-suite`). Certifique-se de que o arquivo `manifest.json` fique diretamente dentro dessa pasta. **Não apague nem mova a pasta** depois de instalar.
2. Abra o gerenciador de extensões digitando na barra de endereços:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
3. Ative a chave **Modo do desenvolvedor** (canto superior direito no Chrome/Brave, ou menu lateral no Edge).
4. Clique em **Carregar sem compactação** (*Load unpacked*).
5. Selecione a **pasta extraída** (aquela que contém o `manifest.json`).
6. Abra ou recarregue [`https://web.whatsapp.com`](https://web.whatsapp.com).

---

### 3. Mozilla Firefox (128+)

#### Instalação permanente (Firefox Developer Edition, Nightly ou ESR)
Por ser distribuído fora da loja da Mozilla, o arquivo `.xpi` precisa que a verificação de assinatura esteja desativada nessas edições:
1. Abra `about:config` na barra de endereços e aceite o aviso.
2. Pesquise por `xpinstall.signatures.required` e altere o valor para **`false`**.
3. Abra `about:addons`, clique no ícone de **engrenagem** (canto superior direito) e escolha **Instalar extensão de um arquivo...** (*Install Add-on From File...*).
4. Selecione o arquivo `wa-power-suite-vX.Y.Z-firefox.xpi` e confirme a instalação.

#### Instalação temporária (Firefox padrão 128+)
1. Abra `about:debugging#/runtime/this-firefox`.
2. Clique em **Carregar extensão temporária...** (*Load Temporary Add-on...*).
3. Selecione o arquivo `wa-power-suite-vX.Y.Z-firefox.xpi`.
4. *(Observação: no modo temporário, será necessário carregar novamente ao reiniciar o Firefox.)*

#### Permissão de acesso no Firefox (MV3)
Caso apareça um aviso amarelo ao abrir o popup da extensão, clique em **Permitir no WhatsApp Web** (ou acesse `about:addons` → *WA Power Suite* → aba **Permissões** e habilite o acesso para `web.whatsapp.com`).

---

### 4. Primeiros passos
1. Ao instalar ou atualizar a extensão, qualquer aba aberta de `https://web.whatsapp.com` é **recarregada automaticamente**.
2. Na primeira abertura (se nenhuma chave de IA estiver salva), aparecerá uma janela rápida oferecendo configurar sua chave gratuita do [Google Gemini](https://aistudio.google.com/apikey) — você pode salvar na hora ou clicar em **Configurar depois**.
3. Clique no **botão verde `⚡ WA`** no topo da lista de conversas (ao lado do logo *WhatsApp*) para abrir todas as configurações direto dentro da página — funciona em abas normais e em janelas no modo App/PWA.
4. *(Opcional)* Para usar **OpenAI (GPT + Whisper)** em vez de Gemini, acesse a aba **Botões & IA** e informe sua chave da [OpenAI Platform](https://platform.openai.com/api-keys). A **tradução de mensagens** já funciona gratuitamente sem precisar de chave.

---

### 5. Como atualizar

#### Auto-update automático (recomendado)
- **Firefox (128+ Developer Edition / Nightly / ESR):** já vem **ativo automaticamente** dentro do `.xpi` (via `firefox-updates.json` com verificação `SHA-256`). O próprio Firefox busca e instala novas versões em segundo plano sem precisar baixar arquivos.
- **Chrome / Chromium / Brave / Edge (gerenciado):** cada Release inclui o pacote `.crx` assinado e o arquivo `updates.xml` prontos para configuração em políticas corporativas/MDM (`ExtensionSettings` com `update_url` apontando para `https://github.com/wagnerddrgr/wa-power-suite/releases/latest/download/updates.xml`).

#### Atualização manual
Quando uma nova versão for lançada, a aba **Update** exibirá o aviso com o link direto para download:
- **Chrome / Edge / Brave:** baixe o novo `.zip`, extraia **substituindo os arquivos na mesma pasta** e clique em **Recarregar** (ícone `↻`) em `chrome://extensions`.
- **Firefox:** baixe o novo `.xpi` e instale/carregue sobre a versão anterior pelo `about:addons` (ou `about:debugging`).

> Suas configurações, chaves de API, respostas rápidas, tarefas, gravações e cofre de mensagens apagadas são **mantidos automaticamente** durante a atualização.
