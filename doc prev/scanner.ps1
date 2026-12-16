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
    $duplexRecusado = $false
    if ($escolhida.legado -or ($Duplex -eq 'true' -and $Fonte -eq 'alimentador' -and $null -ne $selecao)) {
        $fonteSolicitada = if ($Fonte -eq 'alimentador') { 1 } else { 2 }
        if ($Fonte -eq 'alimentador' -and $Duplex -eq 'true') {
            # Alguns drivers WIA exigem FRONT_FIRST junto de FEEDER|DUPLEX.
            try { $selecao.Value = 13 } catch { $selecao.Value = 1; $duplexRecusado = $true }
        } else { $selecao.Value = $fonteSolicitada }
        $configurada = [int]$selecao.Value -band 3
        if ($configurada -ne $fonteSolicitada) {
            throw 'O scanner não confirmou a origem selecionada. Verifique o driver WIA e tente novamente.'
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
            if ($Fonte -eq 'alimentador' -and $tentativasFalha -lt 3 -and ($mensagemFalha -match '(?i)procedimento remoto|remote procedure|não retornou uma imagem|no image|RPC|parâmetro|parameter')) {
                $tentativasFalha++
                Start-Sleep -Milliseconds (400 * $tentativasFalha)
                try {
                    $dispositivo = Obter-Dispositivo $manager $Id
                    if ($escolhida.item) {
                        $item = $null
                        foreach ($candidato in $dispositivo.Items) { if ([string]$candidato.ItemID -eq $escolhida.item) { $item = $candidato; break } }
                    } else { $item = $dispositivo.Items.Item(1) }
                    if ($null -ne $selecao -and $Duplex -eq 'true') { try { $selecao = Obter-Propriedade $dispositivo.Properties 3088; $selecao.Value = 13 } catch { } }
                    continue
                } catch { }
            }
            if ($Fonte -eq 'alimentador' -and $paginas -gt 0 -and $codigoWia -eq -2145320957) { break }
            if ($Fonte -eq 'alimentador' -and $Duplex -eq 'true' -and $paginas -eq 0 -and -not $duplexRecusado -and ([string]$_.Exception.Message -match '(?i)parâmetro|parameter|409')) {
                try { $selecao.Value = 1; $duplexRecusado = $true; continue } catch { }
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
    if ($duplexRecusado) { $aviso = 'O scanner não aceitou frente e verso; as páginas foram digitalizadas pelo alimentador simples.' }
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
