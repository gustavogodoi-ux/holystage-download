# HolyStage para Windows

Projeção de letras, passagens, vídeos e avisos para igrejas. O programa para Windows é do Pro, liberado com uma oferta; o Grátis funciona no navegador, em https://theholystage.com.br. É o novo nome do SlideVivo: quem já usa instala por cima, e as músicas e os cultos continuam lá.

**[Baixar o instalador](https://github.com/gustavogodoi-ux/holystage-download/releases/latest/download/HolyStage-Instalador.exe)** · [Conhecer o HolyStage](https://theholystage.com.br/) · [Testar no navegador](https://theholystage.com.br/app)

O programa ainda não tem assinatura digital, então o Windows pode mostrar um aviso ao abrir. Baixe somente por este endereço. Para conferir o arquivo, compare o resultado do comando abaixo com o SHA-256 publicado em [Releases](https://github.com/gustavogodoi-ux/holystage-download/releases/latest):

```powershell
Get-FileHash HolyStage-Instalador.exe
```

Quem usa o GitHub CLI pode também confirmar que o arquivo saiu deste repositório:

```powershell
gh attestation verify HolyStage-Instalador.exe --repo gustavogodoi-ux/holystage-download
```

Projeto desenvolvido por Gustavo Godoi, da Igreja O Brasil Para Cristo de São Sebastião do Paraíso (MG). Dúvidas e problemas: [WhatsApp (35) 99882-2288](https://wa.me/5535998822288).

`SlideVivo-Instalador.exe` é o mesmo arquivo, mantido para os links antigos.

© 2026 Gustavo Godoi. Todos os direitos reservados.
