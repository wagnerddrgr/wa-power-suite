# WA Power Suite — Extensão Chrome e Firefox para WhatsApp Web

**Versão:** `1.0.4`

Extensão para **Google Chrome** (e navegadores Chromium como Edge e Brave) e **Mozilla Firefox 128+** (Manifest V3) que adiciona recursos avançados de **privacidade**, **gravação silenciosa de chamadas**, **customizações**, **botões adicionais**, **inteligência artificial**, **exportação de dados** e **atualização fora da loja** diretamente no WhatsApp Web.

A interface acompanha automaticamente o **tema claro ou escuro** do WhatsApp Web — incluindo ícones nativos, Popup, Painel Lateral (Side Panel no Chrome / Sidebar no Firefox) e janelas internas (modais e drawers).

> **Guia de instalação:** se você recebeu a extensão em `.zip` (Chrome) ou `.xpi` (Firefox), consulte o passo a passo ilustrado e offline em [`docs/como-instalar.html`](docs/como-instalar.html) (também disponível como `COMO-INSTALAR.html` na pasta `release/`).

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
- **Gravação automática ou sob demanda**: barra flutuante exibida durante chamadas ativas para iniciar, pausar/parar e acompanhar o tempo decorrido.
- **Suporte a voz e vídeo**: opção de capturar o vídeo remoto junto com a câmera local em Picture-in-Picture (PiP), com fallback compatível com Chrome (`captureStream`) e Firefox (`mozCaptureStream`).
- **Salvamento local em `.webm` ou `.ogg`**: opção de download automático ao encerrar a chamada ou download sob demanda (usa `.ogg` automaticamente quando o navegador gravar áudio nesse formato).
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
- **Botão verde `⚡ WA` (Configurações)**: abre diretamente o **painel lateral de configurações dentro do próprio WhatsApp Web** (funciona em abas normais, modo App/PWA, Chrome e Firefox), mantendo o acesso também pelo ícone da extensão na barra do navegador.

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
- Já vem pré-configurada para o repositório oficial **`wagnerddrgr/wa-power-suite`**, com **publicação automática de Releases no GitHub** (anexando `.zip`, `.xpi`, `update.json`, `updates.xml`, `firefox-updates.json` e `COMO-INSTALAR.html`) sempre que alterações são enviadas para a branch `main`.
- Suporta **GitHub Releases** (`usuario/repositorio`) ou URL pública de um manifesto **`update.json`** próprio (além de manifestos nativos `updates.xml` para Chrome e `firefox-updates.json` para Firefox).
- Exibe aviso/badge quando uma nova versão estiver disponível, com link direto para baixar o pacote correspondente.

---

## Instalação

Para instalar a extensão recebida em **`.zip` (Chrome)** ou **`.xpi` (Firefox)**, abra o guia offline detalhado em [`docs/como-instalar.html`](docs/como-instalar.html) (ou `COMO-INSTALAR.html` dentro de `release/`).
