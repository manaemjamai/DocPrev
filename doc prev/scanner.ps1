param(
    [Parameter(Mandatory=$true)][ValidateSet('listar','fontes','digitalizar')][string]$Acao,
    [string]$Caminho,
    [string]$Id,
    [string]$Fonte,
    [ValidateSet('true','false')][string]$Duplex = 'false'
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$categorias = @{
    vidro = 'FB607B1F-43F3-488B-855B-FB703EC342A6'
    alimentador = 'FE131934-F84C-42AD-8DA4-6129CDDD7288'
}
function Obter-Propriedade($props, [int]$numero) {
    foreach ($p in $props) { if ($p.PropertyID -eq $numero) { return $p } }
    return $null
}
function Obter-CodigoWia($erro) {
    while ($null -ne $erro) {
        if ($erro.HResult -in -2145320957, -2145320958, -2145320955) { return $erro.HResult }
        $erro = $erro.InnerException
    }
    return $null
}
function Obter-Dispositivo($manager, $id) {
    foreach ($info in $manager.DeviceInfos) {
        $deviceId = [string]$info.DeviceID
        if (($info.Type -eq 1 -or $deviceId -like 'SWD\EsclUsb\*') -and $deviceId -eq $id) { return $info.Connect() }
    }
    throw 'O scanner selecionado não está disponível. Atualize a lista.'
}
function Encontrar-EndpointEscl($nomeDispositivo) {
    # Impressoras HP expõem o mesmo scanner por WIA e por eSCL/AirScan.
    # O eSCL é o caminho que preserva ADF duplex; descobrimos o endereço
    # anunciado pelo Windows e confirmamos o modelo antes de usá-lo.
    $enderecos = @()
    try {
        $raiz = 'HKLM:\SYSTEM\CurrentControlSet\Enum\SWD\PRINTENUM'
        foreach ($chave in Get-ChildItem -LiteralPath $raiz -ErrorAction SilentlyContinue) {
            try {
                $props = Get-ItemProperty -LiteralPath $chave.PSPath -ErrorAction Stop
                $local = [string]$props.LocationInformation
                if ($local -match '^https?://') {
                    $base = $local.TrimEnd('/') -replace '/WebServices/Device$',''
                    if ($enderecos -notcontains $base) { $enderecos += $base }
                    if ($base -match ':3911$') {
                        $semWsd = $base -replace ':3911$',''
                        if ($enderecos -notcontains $semWsd) { $enderecos += $semWsd }
                    }
                }
            } catch { }
        }
    } catch { return $null }
    foreach ($base in $enderecos) {
        try {
            $resposta = Invoke-WebRequest -Uri ($base + '/eSCL/ScannerCapabilities') -UseBasicParsing -TimeoutSec 2
            $conteudo = [string]$resposta.Content
            if ($conteudo -match '(?i)<(?:[^:>]+:)?ScannerCapabilities') {
                $modelo = [regex]::Match($conteudo, '(?i)<(?:[^:>]+:)?MakeAndModel>([^<]+)').Groups[1].Value
                if (-not $modelo -or $modelo -match [regex]::Escape($nomeDispositivo) -or $nomeDispositivo -match [regex]::Escape($modelo)) {
                    return $base
                }
            }
        } catch { }
    }
    return $null
}
function Digitalizar-Escl($base, $Fonte, $Duplex, $Caminho) {
    # O M479fdw segue o eSCL/Mopria: para o alimentador a origem padrao e
    # pwg:InputSource=Feeder. O valor proprietario scan:InputSource=Adf faz o
    # equipamento aceitar a frente, mas ignora o duplex em alguns firmwares.
    $origem = if ($Fonte -eq 'vidro') { 'Platen' } else { 'Feeder' }
    $duplexo = if ($Duplex -eq 'true' -and $Fonte -eq 'alimentador') { 'true' } else { 'false' }
    # O M479fdw anuncia PDF para o ADF duplex e pode ignorar a segunda face
    # quando o trabalho e solicitado como JPEG.
    $formato = if ($duplexo -eq 'true') { 'application/pdf' } else { 'image/jpeg' }
    $xml = @"
<?xml version="1.0" encoding="UTF-8"?>
<scan:ScanSettings xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
  <pwg:Version>2.63</pwg:Version>
  <scan:Intent>Document</scan:Intent>
  <pwg:ScanRegions>
    <pwg:ScanRegion>
      <pwg:Width>2480</pwg:Width>
      <pwg:Height>3508</pwg:Height>
      <pwg:XOffset>0</pwg:XOffset>
      <pwg:YOffset>0</pwg:YOffset>
      <pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits>
    </pwg:ScanRegion>
  </pwg:ScanRegions>
  <pwg:DocumentFormat>$formato</pwg:DocumentFormat>
  <scan:DocumentFormatExt>$formato</scan:DocumentFormatExt>
  <pwg:InputSource>$origem</pwg:InputSource>
  <scan:ColorMode>RGB24</scan:ColorMode>
  <scan:XResolution>300</scan:XResolution>
  <scan:YResolution>300</scan:YResolution>
  <scan:Duplex>$duplexo</scan:Duplex>
</scan:ScanSettings>
"@
    Add-Type -AssemblyName System.Net.Http
    $cliente = [System.Net.Http.HttpClient]::new()
    $cliente.Timeout = [TimeSpan]::FromSeconds(90)
    try {
        if ($Fonte -eq 'alimentador') {
            try {
                $estadoInicial = $cliente.GetStringAsync(($base + '/eSCL/ScannerStatus')).Result
                if ($estadoInicial -match '(?i)<(?:[^:>]+:)?AdfState>[^<]*(Empty|NoPaper)') {
                    throw 'O scanner informou que o alimentador está sem papel. Coloque as folhas no alimentador e tente novamente.'
                }
            } catch {
                if ($_.Exception.Message -match '(?i)alimentador está sem papel') { throw }
            }
        }
        $conteudo = [System.Net.Http.StringContent]::new($xml, [Text.Encoding]::UTF8, 'text/xml')
        $resposta = $cliente.PostAsync(($base + '/eSCL/ScanJobs'), $conteudo).Result
        if (-not $resposta.IsSuccessStatusCode) { throw ('O scanner recusou o trabalho eSCL (' + [int]$resposta.StatusCode + ').') }
        $localizacao = $resposta.Headers.Location
        if ($null -eq $localizacao) { throw 'O scanner não informou o trabalho de digitalização.' }
        $trabalho = $localizacao.ToString()
        if ($trabalho -notmatch '^https?://') { $trabalho = $base.TrimEnd('/') + '/' + $trabalho.TrimStart('/') }
        $paginas = 0
        $aviso = ''
        while ($true) {
            $estado = $null
            for ($espera = 0; $espera -lt 180; $espera++) {
                Start-Sleep -Milliseconds 500
                try { $estado = $cliente.GetStringAsync(($base + '/eSCL/ScannerStatus')).Result } catch { continue }
                $bloco = [regex]::Match($estado, '(?s)<(?:[^:>]+:)?JobInfo>.*?' + [regex]::Escape(($trabalho -split '/')[-1]) + '.*?</(?:[^:>]+:)?JobInfo>').Value
                if (-not $bloco) { $bloco = $estado }
                $transferir = 0
                [int]::TryParse([regex]::Match($bloco, '(?i)<(?:[^:>]+:)?ImagesToTransfer>(\d+)</').Groups[1].Value, [ref]$transferir) | Out-Null
                $estadoTrabalho = [regex]::Match($bloco, '(?i)<(?:[^:>]+:)?JobState>([^<]+)').Groups[1].Value
                $adf = [regex]::Match($estado, '(?i)<(?:[^:>]+:)?AdfState>([^<]+)').Groups[1].Value
                if ($transferir -gt 0) { break }
                if ($estadoTrabalho -match 'Completed|Canceled|Aborted') { break }
                if ($Fonte -eq 'alimentador' -and $adf -match 'Empty|NoPaper') { break }
            }
            if ($Fonte -eq 'alimentador' -and $estado -match '(?i)<(?:[^:>]+:)?AdfState>[^<]*(Empty|NoPaper)') {
                if ($paginas -eq 0) { throw 'O scanner informou que o alimentador está sem papel. Coloque as folhas no alimentador e tente novamente.' }
                break
            }
            $blocoAtual = [regex]::Match($estado, '(?s)<(?:[^:>]+:)?JobInfo>.*?' + [regex]::Escape(($trabalho -split '/')[-1]) + '.*?</(?:[^:>]+:)?JobInfo>').Value
            if (-not $blocoAtual) { $blocoAtual = $estado }
            $transferirAtual = 0
            [int]::TryParse([regex]::Match($blocoAtual, '(?i)<(?:[^:>]+:)?ImagesToTransfer>(\d+)</').Groups[1].Value, [ref]$transferirAtual) | Out-Null
            $estadoAtual = [regex]::Match($blocoAtual, '(?i)<(?:[^:>]+:)?JobState>([^<]+)').Groups[1].Value
            if ($transferirAtual -le 0) {
                if ($estadoAtual -match 'Canceled|Aborted') { throw 'O scanner cancelou o trabalho de digitalização.' }
                if ($estadoAtual -match 'Completed') { break }
                continue
            }
            $respostaDocumento = $cliente.GetAsync(($trabalho.TrimEnd('/') + '/NextDocument')).Result
            if (-not $respostaDocumento.IsSuccessStatusCode) { throw ('O scanner não retornou o documento (' + [int]$respostaDocumento.StatusCode + ').') }
            $tipoDocumento = [string]$respostaDocumento.Content.Headers.ContentType.MediaType
            $imagem = $respostaDocumento.Content.ReadAsByteArrayAsync().Result
            if ($null -eq $imagem -or $imagem.Length -eq 0) { throw 'O scanner não retornou nenhuma imagem.' }
            $paginas++
            $extensaoDocumento = if ($tipoDocumento -match '(?i)pdf' -or ([Text.Encoding]::ASCII.GetString($imagem, 0, [Math]::Min(4, $imagem.Length)) -eq '%PDF')) { 'pdf' } else { 'jpg' }
            [IO.File]::WriteAllBytes((Join-Path $Caminho (('pagina-{0:D6}.' + $extensaoDocumento) -f $paginas)), $imagem)
            if ($Fonte -eq 'vidro') { break }
        }
        [PSCustomObject]@{ quantidade = $paginas; aviso = $aviso; mime = $(if ($duplexo -eq 'true') { 'application/pdf' } else { 'image/jpeg' }) } | ConvertTo-Json -Compress
    } finally {
        try { $null = $cliente.DeleteAsync($trabalho).Wait(3000) } catch { }
        $cliente.Dispose()
    }
}
function Obter-Fontes($dispositivo) {
    $fontes = @()
    foreach ($item in $dispositivo.Items) {
        $cat = Obter-Propriedade $item.Properties 4125
        if ($null -eq $cat) { continue }
        $valor = ([string]$cat.Value).Trim([char[]]'{}').ToUpperInvariant()
        if ($valor -eq $categorias.vidro) { $fontes += [PSCustomObject]@{id='vidro';nome='Vidro do scanner';item=[string]$item.ItemID;legado=$false} }
        if ($valor -eq $categorias.alimentador) { $fontes += [PSCustomObject]@{id='alimentador';nome='Alimentador de documentos';item=[string]$item.ItemID;legado=$false} }
    }
    if ($fontes.Count -gt 0) { return $fontes }
    $capacidades = Obter-Propriedade $dispositivo.Properties 3086
    $selecao = Obter-Propriedade $dispositivo.Properties 3088
    if ($null -ne $capacidades -and $null -ne $selecao) {
        $flags = [int]$capacidades.Value
        if ($flags -band 2) { $fontes += [PSCustomObject]@{id='vidro';nome='Vidro do scanner';item='';legado=$true} }
        if ($flags -band 1) { $fontes += [PSCustomObject]@{id='alimentador';nome='Alimentador de documentos';item='';legado=$true} }
    }
    if ($fontes.Count -eq 0 -and $dispositivo.Items.Count -gt 0) {
        $fontes += [PSCustomObject]@{id='padrao';nome='Fonte padrão do scanner';item='';legado=$false}
    }
    return $fontes
}
try {
    $manager = New-Object -ComObject WIA.DeviceManager
    if ($Acao -eq 'listar') {
        $scanners = @(
            foreach ($info in $manager.DeviceInfos) {
                $deviceId = [string]$info.DeviceID
                if ($info.Type -eq 1 -or $deviceId -like 'SWD\EsclUsb\*') {
                    $nome = ''
                    foreach ($property in $info.Properties) { if ($property.PropertyID -eq 7) { $nome = [string]$property.Value; break } }
                    if (-not $nome) { $nome = 'Scanner WIA' }
                    $interface = if ($deviceId -like 'SWD\EsclUsb\*') { 'USB/eSCL' } else { 'WSD/WIA' }
                    [PSCustomObject]@{ nome = ($nome + ' · ' + $interface); id = $deviceId }
                }
            }
        )
        ConvertTo-Json -InputObject $scanners -Compress -Depth 3
        exit 0
    }
    if (-not $Id) { throw 'Selecione um scanner.' }
    $dispositivo = Obter-Dispositivo $manager $Id
    if ($Acao -eq 'digitalizar') {
        $nomeScanner = ''
        foreach ($prop in $dispositivo.Properties) { if ($prop.PropertyID -eq 7) { $nomeScanner = [string]$prop.Value; break } }
        $endpointEscl = Encontrar-EndpointEscl $nomeScanner
        if ($endpointEscl) {
            if (-not $Caminho -or -not $Fonte) { throw 'Selecione uma fonte de digitalização.' }
            Digitalizar-Escl $endpointEscl $Fonte $Duplex $Caminho
            exit 0
        }
        if ($nomeScanner -match '(?i)M479fdw') {
            throw 'Não foi possível localizar o endpoint eSCL do HP M479fdw. Verifique a conexão de rede do scanner.'
        }
    }
    $fontes = @(Obter-Fontes $dispositivo)
    if ($Acao -eq 'fontes') {
        $dados = @($fontes | ForEach-Object { [PSCustomObject]@{id=$_.id;nome=$_.nome} })
        ConvertTo-Json -InputObject $dados -Compress -Depth 3
        exit 0
    }
    if (-not $Caminho -or -not $Fonte) { throw 'Selecione uma fonte de digitalização.' }
    $escolhida = $fontes | Where-Object { $_.id -eq $Fonte } | Select-Object -First 1
    if ($null -eq $escolhida) { throw 'A fonte selecionada não está disponível neste scanner.' }
    $selecao = Obter-Propriedade $dispositivo.Properties 3088
    if ($escolhida.legado -or ($Duplex -eq 'true' -and $Fonte -eq 'alimentador' -and $null -ne $selecao)) {
        $fonteSolicitada = if ($Fonte -eq 'alimentador') { 1 } else { 2 }
        if ($Fonte -eq 'alimentador' -and $Duplex -eq 'true') {
            # No WIA atual, DUPLEX é uma flag independente (4). FEEDER (1)
            # é uma flag legada e a combinação 5 é rejeitada pelo HP/eSCL
            # quando a transferência começa.
            try { $selecao.Value = 4 } catch { throw 'O driver WIA não confirmou o modo frente e verso.' }
        } else { $selecao.Value = $fonteSolicitada }
        $configurada = [int]$selecao.Value
        $origemConfirmada = if ($Fonte -eq 'alimentador' -and $Duplex -eq 'true') {
            (($configurada -band 4) -eq 4)
        } else {
            (($configurada -band 3) -eq $fonteSolicitada)
        }
        if (-not $origemConfirmada) {
            throw 'O scanner não confirmou a origem selecionada. Verifique o driver WIA e tente novamente.'
        }
        if ($Fonte -eq 'alimentador') {
            # Zero solicita todas as folhas disponíveis e evita que o driver
            # encerre o lote após apenas uma página.
            $paginasWia = Obter-Propriedade $dispositivo.Properties 3096
            if ($null -ne $paginasWia) { $paginasWia.Value = 0 }
        }
    }
    $item = $null
    if ($escolhida.item) {
        foreach ($candidato in $dispositivo.Items) { if ([string]$candidato.ItemID -eq $escolhida.item) { $item = $candidato; break } }
    } else { $item = $dispositivo.Items.Item(1) }
    if ($null -eq $item) { throw 'A fonte selecionada não está disponível.' }
    $formatoPng='{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}'
    $formatoBmp='{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}'
    $formatoJpeg='{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'
    $formatos=@($item.Formats | ForEach-Object { ([string]$_).ToUpperInvariant() })
    if ($formatos -contains $formatoPng) { $formato=$formatoPng; $extensao='png'; $mime='image/png' }
    elseif ($formatos -contains $formatoJpeg) { $formato=$formatoJpeg; $extensao='jpg'; $mime='image/jpeg' }
    elseif ($formatos -contains $formatoBmp) { $formato=$formatoBmp; $extensao='bmp'; $mime='image/bmp' }
    else { throw 'O scanner não oferece um formato de imagem compatível.' }
    $paginas = 0
    $aviso = ''
    $tentativasFalha = 0
    do {
        try {
            $imagem = $item.Transfer($formato)
            if ($null -eq $imagem) { throw 'O scanner não retornou uma imagem.' }
            $nomeArquivo = (('pagina-{0:D6}' -f ($paginas + 1)) + '.' + $extensao)
            $arquivo = Join-Path $Caminho $nomeArquivo
            $imagem.SaveFile($arquivo)
            if ($extensao -eq 'bmp') {
                Add-Type -AssemblyName System.Drawing
                $bmp = [System.Drawing.Bitmap]::new($arquivo)
                $jpegArquivo = [System.IO.Path]::ChangeExtension($arquivo, '.jpg')
                $bmp.Save($jpegArquivo, [System.Drawing.Imaging.ImageFormat]::Jpeg)
                $bmp.Dispose()
                Remove-Item -LiteralPath $arquivo -Force
                $extensao = 'jpg'
                $mime = 'image/jpeg'
            }
            $paginas++
            $tentativasFalha = 0
        } catch {
            $codigoWia = Obter-CodigoWia $_.Exception
            $mensagemFalha = [string]$_.Exception.Message
            if ($Fonte -eq 'alimentador' -and $tentativasFalha -lt 12 -and ($mensagemFalha -match '(?i)procedimento remoto|remote procedure|não retornou uma imagem|no image|RPC|parâmetro|parameter|ocupado|busy')) {
                $tentativasFalha++
                Start-Sleep -Milliseconds ([Math]::Min(3000, 700 * $tentativasFalha))
                try {
                    $dispositivo = Obter-Dispositivo $manager $Id
                    if ($escolhida.item) {
                        $item = $null
                        foreach ($candidato in $dispositivo.Items) { if ([string]$candidato.ItemID -eq $escolhida.item) { $item = $candidato; break } }
                    } else { $item = $dispositivo.Items.Item(1) }
                    if ($null -ne $selecao -and $Duplex -eq 'true') { $selecao = Obter-Propriedade $dispositivo.Properties 3088; $selecao.Value = 4 }
                    if ($Fonte -eq 'alimentador') {
                        $paginasWia = Obter-Propriedade $dispositivo.Properties 3096
                        if ($null -ne $paginasWia) { $paginasWia.Value = 0 }
                    }
                    continue
                } catch { }
            }
            if ($Fonte -eq 'alimentador' -and $paginas -gt 0 -and $codigoWia -eq -2145320957) { break }
            if ($Fonte -eq 'alimentador' -and $Duplex -eq 'true' -and $paginas -eq 0 -and ([string]$_.Exception.Message -match '(?i)parâmetro|parameter|409')) {
                throw 'O scanner iniciou o alimentador, mas o driver não manteve o modo frente e verso.'
            }
            if ($paginas -eq 0) { throw }
            if ($codigoWia -eq -2145320958) {
                $aviso = 'A digitalização parou após ' + $paginas + ' página(s). Verifique se há papel preso no alimentador.'
            } else {
                $aviso = 'A digitalização parou após ' + $paginas + ' página(s): ' + $_.Exception.Message
            }
            break
        }
    } while ($Fonte -eq 'alimentador')
    ConvertTo-Json -InputObject @{quantidade=$paginas;aviso=$aviso;mime=$mime} -Compress
} catch {
    if ($null -ne $paginas -and $paginas -gt 0) {
        if (-not $aviso) { $aviso = 'A digitalização foi interrompida após ' + $paginas + ' página(s), mas as páginas capturadas foram preservadas.' }
        ConvertTo-Json -InputObject @{quantidade=$paginas;aviso=$aviso;mime=$mime} -Compress
        exit 0
    }
    $codigoWia = Obter-CodigoWia $_.Exception
    if ($codigoWia -eq -2145320957) {
        [Console]::Error.WriteLine('O scanner informou que o alimentador está sem papel. Coloque as folhas no alimentador ou selecione Vidro do scanner se o documento estiver no vidro.')
    } elseif ($codigoWia -eq -2145320958) {
        [Console]::Error.WriteLine('O scanner informou que há papel preso no alimentador. Retire o papel preso e tente novamente.')
    } elseif ($codigoWia -eq -2145320955) {
        [Console]::Error.WriteLine('O scanner está desconectado ou desligado. Verifique a conexão e tente novamente.')
    } else {
        [Console]::Error.WriteLine($_.Exception.Message)
    }
    exit 1
}
