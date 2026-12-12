# Foto Mágica print helper for the DNP DS-RX1 (DESIGN §10).
#
# Started once by main (WindowsDnpPrinter) with Windows PowerShell 5.1, kept alive, and fed one JSON
# request per line on stdin. Each answer is one line on stdout prefixed with 'FMJ '. Both directions
# are ASCII: main escapes non-ASCII as \uXXXX, and so does this script.
#
# Actions:
#   list          every local queue: name, PRINTER_STATUS bits, "use printer offline"
#   capabilities  the queue's PrintCapabilities as features and options (qualified names)
#   print         merge the requested options into the queue's ticket, check the driver kept the
#                 required ones (the 2inch cut first), save that ticket as the queue's printing
#                 preferences and print the JPEG with System.Drawing on those preferences: no dialog,
#                 one page per copy, the whole page covered. With restore, the preferences that were
#                 there before go back once the job is spooled (the job keeps its own copy).
#   preferences   the options the queue's saved printing preferences select (read only)
#
# Choosing the options is not done here: main decides from the capabilities, in tested TypeScript.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Printing
Add-Type -AssemblyName ReachFramework
Add-Type -AssemblyName System.Drawing

$PSF = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework'
$PSK = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords'
$server = New-Object System.Printing.LocalPrintServer
$queueTypes = [System.Printing.EnumeratedPrintQueueTypes[]]@('Local', 'Connections')

function Write-Response($response) {
  $json = ConvertTo-Json -InputObject $response -Compress -Depth 10
  $json = [regex]::Replace($json, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
  [Console]::Out.WriteLine('FMJ ' + $json)
  [Console]::Out.Flush()
}

function Fail([string]$stage, [string]$message) {
  return @{ ok = $false; stage = $stage; message = $message }
}

function Resolve-QName([System.Xml.XmlNode]$node, [string]$qname) {
  if (-not $qname) { return $null }
  $parts = $qname.Split(':', 2)
  if ($parts.Length -eq 2) { $ns = $node.GetNamespaceOfPrefix($parts[0]); $local = $parts[1] }
  else { $ns = $node.GetNamespaceOfPrefix(''); $local = $parts[0] }
  if (-not $ns) { $ns = '' }
  return @{ ns = $ns; name = $local }
}

function Test-PsfChild($node, [string]$localName) {
  return ($node.NodeType -eq [System.Xml.XmlNodeType]::Element -and $node.LocalName -eq $localName -and $node.NamespaceURI -eq $PSF)
}

function Get-DisplayName([System.Xml.XmlElement]$element) {
  foreach ($property in $element.ChildNodes) {
    if (-not (Test-PsfChild $property 'Property')) { continue }
    $q = Resolve-QName $property $property.GetAttribute('name')
    if ($q -and $q.ns -eq $PSK -and $q.name -eq 'DisplayName') {
      foreach ($value in $property.ChildNodes) { if (Test-PsfChild $value 'Value') { return $value.InnerText } }
    }
  }
  return $null
}

function Get-Scored([System.Xml.XmlElement]$element) {
  $scored = @{}
  foreach ($property in $element.ChildNodes) {
    if (-not (Test-PsfChild $property 'ScoredProperty')) { continue }
    $q = Resolve-QName $property $property.GetAttribute('name')
    if (-not $q -or $q.ns -ne $PSK) { continue }
    foreach ($value in $property.ChildNodes) {
      if (-not (Test-PsfChild $value 'Value')) { continue }
      $number = 0.0
      if ([double]::TryParse($value.InnerText, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$number)) {
        $scored[$q.name] = $number
      }
    }
  }
  return $scored
}

function New-PsfNamespaces([System.Xml.XmlDocument]$document) {
  $namespaces = New-Object System.Xml.XmlNamespaceManager($document.NameTable)
  $namespaces.AddNamespace('psf', $PSF)
  return ,$namespaces
}

function Get-Queue([string]$name) {
  # Direct GetPrintQueue loads the real per-user UserPrintTicket (Printing Preferences);
  # GetPrintQueues() populates UserPrintTicket from DefaultPrintTicket (Printing Defaults),
  # which drops per-user settings like the DS-RX1 2inch cut.
  try {
    return $server.GetPrintQueue($name)
  } catch { }
  foreach ($queue in $server.GetPrintQueues($queueTypes)) {
    if ($queue.FullName -eq $name -or $queue.Name -eq $name) { return $queue }
    $queue.Dispose()
  }
  return $null
}

function Get-PortType([string]$portName) {
  if ([string]::IsNullOrWhiteSpace($portName)) { return $null }
  if ($portName -match '^USB') { return 'USB' }
  if ($portName -match '^WSD') { return 'WSD' }
  if ($portName -match '^(IP_|TCP|Standard TCP)') { return 'TCP' }
  if ($portName -match '^LPT') { return 'LPT' }
  if ($portName -match '^COM') { return 'COM' }
  if ($portName -match '^FILE:') { return 'FILE' }
  if ($portName -match '^PORTPROMPT:') { return 'PORTPROMPT' }
  return 'OTHER'
}

function Get-SpoolerService {
  try {
    $svc = Get-Service -Name Spooler -ErrorAction Stop
    return @{ status = [string]$svc.Status; startType = [string]$svc.StartType }
  } catch {
    return $null
  }
}

function Get-UsbPrinterDevices {
  $devices = New-Object System.Collections.ArrayList
  try {
    $entities = Get-CimInstance -ClassName Win32_PnPEntity -Filter "DeviceID LIKE 'USB%' OR PNPClass = 'Printer' OR PNPClass = 'PrintQueue'" -ErrorAction Stop
    foreach ($dev in $entities) {
      $id = if ($null -ne $dev.DeviceID) { [string]$dev.DeviceID } else { '' }
      $name = if ($null -ne $dev.Name) { [string]$dev.Name } else { '' }
      $mfr = if ($null -ne $dev.Manufacturer) { [string]$dev.Manufacturer } else { '' }
      $cls = if ($null -ne $dev.PNPClass) { [string]$dev.PNPClass } else { '' }
      $vid = if ($id -match 'VID_([0-9A-Fa-f]{4})') { $Matches[1].ToUpperInvariant() } else { $null }
      $pid = if ($id -match 'PID_([0-9A-Fa-f]{4})') { $Matches[1].ToUpperInvariant() } else { $null }
      $isDnp = ($vid -eq '1452') -or ($name -match 'DNP|DS-RX1') -or ($mfr -match 'DNP|Dai Nippon')
      $relevant = $isDnp -or ($cls -in @('Printer', 'PrintQueue', 'Image')) -or ($name -match 'Printer|Impressora|USB Printing Support')
      if (-not $relevant) { continue }
      [void]$devices.Add(@{
        name = if ($name) { $name } else { $null }
        manufacturer = if ($mfr) { $mfr } else { $null }
        deviceId = if ($id) { $id } else { $null }
        vid = $vid
        pid = $pid
        status = if ($null -ne $dev.Status) { [string]$dev.Status } else { $null }
        isDnp = [bool]$isDnp
      })
      if ($devices.Count -ge 25) { break }
    }
  } catch { }
  return ,$devices
}

function Invoke-List {
  $driverVersions = @{}
  $dnpDrivers = New-Object System.Collections.ArrayList
  try {
    foreach ($drv in (Get-CimInstance -ClassName Win32_PrinterDriver -ErrorAction Stop)) {
      $rawName = if ($null -ne $drv.Name) { [string]$drv.Name } else { '' }
      $shortName = ($rawName -split ',')[0].Trim()
      $ver = if ($null -ne $drv.Version) { [string]$drv.Version } else { $null }
      if ($shortName -and -not $driverVersions.ContainsKey($shortName)) { $driverVersions[$shortName] = $ver }
      if ($shortName -match 'DNP|DS-RX1') {
        [void]$dnpDrivers.Add(@{ name = $shortName; version = $ver })
      }
    }
  } catch { }

  $cimByName = @{}
  try {
    foreach ($printer in (Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop)) {
      $drvName = if ($null -ne $printer.DriverName) { [string]$printer.DriverName } else { $null }
      $portName = if ($null -ne $printer.PortName) { [string]$printer.PortName } else { $null }
      $cimByName[$printer.Name] = @{
        shareName = if ($printer.ShareName) { [string]$printer.ShareName } else { $null }
        portName = $portName
        portType = (Get-PortType $portName)
        driverName = $drvName
        driverVersion = if ($drvName -and $driverVersions.ContainsKey($drvName)) { $driverVersions[$drvName] } else { $null }
        printProcessor = if ($printer.PrintProcessor) { [string]$printer.PrintProcessor } else { $null }
        attributes = if ($null -ne $printer.Attributes) { [int]$printer.Attributes } else { $null }
        workOffline = [bool]$printer.WorkOffline
        isDefault = [bool]$printer.Default
        location = if ($printer.Location) { [string]$printer.Location } else { $null }
        comment = if ($printer.Comment) { [string]$printer.Comment } else { $null }
        pnpDeviceId = if ($printer.PSObject.Properties['PNPDeviceID'] -and $printer.PNPDeviceID) { [string]$printer.PNPDeviceID } else { $null }
      }
    }
  } catch { }

  $printers = New-Object System.Collections.ArrayList
  foreach ($queue in $server.GetPrintQueues($queueTypes)) {
    $meta = $null
    if ($cimByName.ContainsKey($queue.FullName)) { $meta = $cimByName[$queue.FullName] }
    elseif ($cimByName.ContainsKey($queue.Name)) { $meta = $cimByName[$queue.Name] }
    $jobs = $null
    try { $jobs = [int]$queue.NumberOfJobs } catch { }
    [void]$printers.Add(@{
      name = $queue.FullName
      status = [int]$queue.QueueStatus
      workOffline = if ($null -ne $meta) { $meta.workOffline } else { $null }
      isDefault = if ($null -ne $meta) { $meta.isDefault } else { $null }
      driverName = if ($null -ne $meta) { $meta.driverName } else { $null }
      driverVersion = if ($null -ne $meta) { $meta.driverVersion } else { $null }
      shareName = if ($null -ne $meta) { $meta.shareName } else { $null }
      portName = if ($null -ne $meta) { $meta.portName } else { $null }
      portType = if ($null -ne $meta) { $meta.portType } else { $null }
      printProcessor = if ($null -ne $meta) { $meta.printProcessor } else { $null }
      attributes = if ($null -ne $meta) { $meta.attributes } else { $null }
      queuedJobs = $jobs
      location = if ($null -ne $meta) { $meta.location } else { $null }
      comment = if ($null -ne $meta) { $meta.comment } else { $null }
      pnpDeviceId = if ($null -ne $meta) { $meta.pnpDeviceId } else { $null }
    })
    $queue.Dispose()
  }
  return @{
    ok = $true
    printers = $printers
    spoolerService = (Get-SpoolerService)
    usbDevices = (Get-UsbPrinterDevices)
    dnpDrivers = $dnpDrivers
  }
}

function Invoke-Capabilities([string]$name) {
  $queue = Get-Queue $name
  if (-not $queue) { return (Fail 'not-found' "queue not found: $name") }
  try {
    $document = New-Object System.Xml.XmlDocument
    $document.Load($queue.GetPrintCapabilitiesAsXml())
    $namespaces = New-PsfNamespaces $document
    $features = New-Object System.Collections.ArrayList
    foreach ($feature in $document.SelectNodes('//psf:Feature', $namespaces)) {
      $q = Resolve-QName $feature $feature.GetAttribute('name')
      if (-not $q) { continue }
      $options = New-Object System.Collections.ArrayList
      foreach ($option in $feature.ChildNodes) {
        if (-not (Test-PsfChild $option 'Option')) { continue }
        $oq = Resolve-QName $option $option.GetAttribute('name')
        if (-not $oq) { continue }
        [void]$options.Add(@{ ns = $oq.ns; name = $oq.name; displayName = (Get-DisplayName $option); scored = (Get-Scored $option) })
      }
      [void]$features.Add(@{ ns = $q.ns; name = $q.name; displayName = (Get-DisplayName $feature); options = $options })
    }
    return @{ ok = $true; features = $features }
  } finally {
    $queue.Dispose()
  }
}

function New-DeltaTicket($settings) {
  $prefixes = @{}
  $index = 0
  foreach ($setting in $settings) {
    foreach ($uri in @($setting.feature.ns, $setting.option.ns)) {
      if (-not $prefixes.ContainsKey($uri)) { $prefixes[$uri] = "n$index"; $index++ }
    }
  }
  $xml = New-Object System.Text.StringBuilder
  [void]$xml.Append('<?xml version="1.0" encoding="UTF-8"?><psf:PrintTicket version="1" xmlns:psf="' + $PSF + '"')
  foreach ($uri in $prefixes.Keys) { [void]$xml.Append(' xmlns:' + $prefixes[$uri] + '="' + [Security.SecurityElement]::Escape($uri) + '"') }
  [void]$xml.Append('>')
  foreach ($setting in $settings) {
    $feature = $prefixes[$setting.feature.ns] + ':' + $setting.feature.name
    $option = $prefixes[$setting.option.ns] + ':' + $setting.option.name
    [void]$xml.Append('<psf:Feature name="' + $feature + '"><psf:Option name="' + $option + '"/></psf:Feature>')
  }
  [void]$xml.Append('</psf:PrintTicket>')
  $stream = New-Object System.IO.MemoryStream -ArgumentList (, [Text.Encoding]::UTF8.GetBytes($xml.ToString()))
  return (New-Object System.Printing.PrintTicket -ArgumentList $stream)
}

function Find-SelectedOption([System.Xml.XmlDocument]$document, $namespaces, $wanted) {
  foreach ($feature in $document.SelectNodes('//psf:Feature', $namespaces)) {
    $q = Resolve-QName $feature $feature.GetAttribute('name')
    if (-not $q -or $q.ns -ne $wanted.ns -or $q.name -ne $wanted.name) { continue }
    foreach ($option in $feature.ChildNodes) {
      if (Test-PsfChild $option 'Option') { return (Resolve-QName $option $option.GetAttribute('name')) }
    }
    return $null
  }
  return $null
}

function Send-Job([string]$printer, [byte[]]$devmode, $request) {
  $image = [System.Drawing.Image]::FromFile($request.jpegPath)
  $document = New-Object System.Drawing.Printing.PrintDocument
  $handle = [IntPtr]::Zero
  try {
    $document.PrinterSettings.PrinterName = $printer
    if (-not $document.PrinterSettings.IsValid) { return (Fail 'not-found' "printer settings invalid for $printer") }
    # With $devmode null the job runs on the queue's printing preferences, which Invoke-Print just set:
    # that is how the 2inch cut reaches the DS-RX1 (as when the operator picks it in the driver dialog).
    # A DEVMODE passed through System.Drawing reached the driver without it, and the sheet came out uncut.
    if ($devmode) {
      $handle = [Runtime.InteropServices.Marshal]::AllocHGlobal($devmode.Length)
      [Runtime.InteropServices.Marshal]::Copy($devmode, 0, $handle, $devmode.Length)
      $document.PrinterSettings.SetHdevmode($handle)
      $document.DefaultPageSettings.SetHdevmode($handle)
    }
    $document.PrinterSettings.Copies = 1
    $document.DocumentName = $request.documentName
    # StandardPrintController: no "Printing page 1" window either.
    $document.PrintController = New-Object System.Drawing.Printing.StandardPrintController

    $bounds = $document.DefaultPageSettings.Bounds
    if (($bounds.Width -gt $bounds.Height) -ne ($image.Width -gt $image.Height)) {
      return (Fail 'page' ("driver page is {0}x{1} (1/100 in), montage is {2}x{3} px: not rotating or stretching it" -f $bounds.Width, $bounds.Height, $image.Width, $image.Height))
    }

    $global:fmJobImage = $image
    $global:fmPagesLeft = [int]$request.copies
    $document.add_PrintPage([System.Drawing.Printing.PrintPageEventHandler] {
        param($sender, $page)
        $graphics = $page.Graphics
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        # The origin is the printable corner; shifting by the hard margin covers the whole sheet.
        $margins = $page.PageSettings
        $graphics.DrawImage($global:fmJobImage, [single](-$margins.HardMarginX), [single](-$margins.HardMarginY), [single]$page.PageBounds.Width, [single]$page.PageBounds.Height)
        $global:fmPagesLeft--
        $page.HasMorePages = ($global:fmPagesLeft -gt 0)
      })
    try {
      $document.Print()
    } catch {
      return (Fail 'spool' $_.Exception.Message)
    }
    return @{ ok = $true; page = @{ width = $bounds.Width; height = $bounds.Height } }
  } finally {
    if ($handle -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::FreeHGlobal($handle) }
    $global:fmJobImage = $null
    $document.Dispose()
    $image.Dispose()
  }
}

function Invoke-Print($request) {
  $queue = Get-Queue $request.printer
  if (-not $queue) { return (Fail 'not-found' "queue not found: $($request.printer)") }
  try {
    $base = $queue.UserPrintTicket
    if (-not $base) { $base = $queue.DefaultPrintTicket }
    $merged = $queue.MergeAndValidatePrintTicket($base, (New-DeltaTicket $request.settings))
    $ticket = $merged.ValidatedPrintTicket

    # The driver may resolve a conflict by changing an option: a required one changed stops here.
    $document = New-Object System.Xml.XmlDocument
    $document.Load($ticket.GetXmlStream())
    $namespaces = New-PsfNamespaces $document
    foreach ($setting in $request.settings) {
      if (-not $setting.required) { continue }
      $got = Find-SelectedOption $document $namespaces $setting.feature
      if (-not $got -or $got.ns -ne $setting.option.ns -or $got.name -ne $setting.option.name) {
        $kept = 'nothing'
        if ($got) { $kept = $got.name }
        $response = Fail 'rejected' ("driver kept {0} for {1} instead of {2}" -f $kept, $setting.feature.name, $setting.option.name)
        $response['role'] = $setting.role
        $response['got'] = $got
        return $response
      }
    }

    # Save the ticket as this user's printing preferences for the queue; the job then prints on them.
    # If Windows refuses (rights), fall back to a DEVMODE converted from the same ticket.
    $devmode = $null
    $previous = $null
    $saved = $false
    try {
      # No per-user ticket yet: the queue's default is what other programs print with, so restore that.
      $previous = $queue.UserPrintTicket
      if (-not $previous) { $previous = $queue.DefaultPrintTicket }
      $queue.UserPrintTicket = $ticket
      $queue.Commit()
      $saved = $true
    } catch {
      [Console]::Error.WriteLine("preferences not saved, using a DEVMODE: $($_.Exception.Message)")
      $converter = New-Object System.Printing.Interop.PrintTicketConverter -ArgumentList $queue.FullName, ([System.Printing.Interop.PrintTicketConverter]::MaxPrintSchemaVersion)
      try {
        $devmode = $converter.ConvertPrintTicketToDevMode($ticket, [System.Printing.Interop.BaseDevModeType]::UserDefault)
      } finally {
        $converter.Dispose()
      }
    }
    try {
      return (Send-Job $queue.FullName $devmode $request)
    } finally {
      # The spooled job carries its own settings, so the operator's earlier preferences can go back.
      if ($request.restore -and $saved -and $previous) {
        try {
          $queue.UserPrintTicket = $previous
          $queue.Commit()
        } catch {
          [Console]::Error.WriteLine("preferences not restored: $($_.Exception.Message)")
        }
      }
    }
  } finally {
    $queue.Dispose()
  }
}

function Invoke-Preferences([string]$name) {
  $queue = Get-Queue $name
  if (-not $queue) { return (Fail 'not-found' "queue not found: $name") }
  try {
    $ticket = $queue.UserPrintTicket
    if (-not $ticket) { $ticket = $queue.DefaultPrintTicket }
    $document = New-Object System.Xml.XmlDocument
    $document.Load($ticket.GetXmlStream())
    $namespaces = New-PsfNamespaces $document
    $selections = New-Object System.Collections.ArrayList
    foreach ($feature in $document.SelectNodes('//psf:Feature', $namespaces)) {
      $q = Resolve-QName $feature $feature.GetAttribute('name')
      if (-not $q) { continue }
      foreach ($option in $feature.ChildNodes) {
        if (-not (Test-PsfChild $option 'Option')) { continue }
        $oq = Resolve-QName $option $option.GetAttribute('name')
        if ($oq) { [void]$selections.Add(@{ feature = $q; option = $oq }) }
        break
      }
    }
    return @{ ok = $true; selections = $selections }
  } finally {
    $queue.Dispose()
  }
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $id = $null
  try {
    $request = ConvertFrom-Json -InputObject $line
    $id = $request.id
    switch ($request.action) {
      'list' { $response = Invoke-List }
      'capabilities' { $response = Invoke-Capabilities $request.printer }
      'print' { $response = Invoke-Print $request }
      'preferences' { $response = Invoke-Preferences $request.printer }
      default { $response = Fail 'exception' "unknown action: $($request.action)" }
    }
  } catch {
    $response = Fail 'exception' $_.Exception.Message
  }
  # A stray value written by a .NET call would turn the answer into an array; the answer is the last item.
  if ($response -is [array]) { $response = $response[-1] }
  if ($null -ne $id) {
    $response['id'] = [int]$id
    Write-Response $response
  }
}
