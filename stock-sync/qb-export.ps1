# Reads the inventory item list from QuickBooks Desktop through the QuickBooks SDK
# (qbXML request processor that ships with QuickBooks) and saves the raw response.
# Written for PowerShell 2.0 (Windows 7). Must run in 32-bit PowerShell, because the
# QuickBooks request processor is a 32-bit component. sync.js takes care of that.
#
# Exit codes: 0 ok, 2 can't connect to QuickBooks, 3 access not allowed, 4 QuickBooks returned an error.
param(
  [string]$CompanyFile = "",
  [Parameter(Mandatory = $true)][string]$OutFile,
  [string]$AppName = "ACE Website Stock Sync"
)

$ErrorActionPreference = "Stop"

function Build-Request([string]$version) {
  return "<?xml version=`"1.0`" encoding=`"utf-8`"?><?qbxml version=`"$version`"?>" +
    "<QBXML><QBXMLMsgsRq onError=`"stopOnError`">" +
    "<ItemInventoryQueryRq requestID=`"1`"><ActiveStatus>ActiveOnly</ActiveStatus></ItemInventoryQueryRq>" +
    "</QBXMLMsgsRq></QBXML>"
}

$rp = $null
$ticket = $null
try {
  try {
    $rp = New-Object -ComObject QBXMLRP2.RequestProcessor
  } catch {
    [Console]::Error.WriteLine("QuickBooks SDK component not found on this computer. Is QuickBooks Desktop installed here? " + $_.Exception.Message)
    exit 2
  }

  try {
    $rp.OpenConnection2("", $AppName, 1)          # 1 = local QuickBooks Desktop
    $ticket = $rp.BeginSession($CompanyFile, 2)  # 2 = use whatever mode the file is open in
  } catch {
    $msg = $_.Exception.Message
    if ($msg -match "permission|not authorized|access") {
      [Console]::Error.WriteLine("QuickBooks did not allow access. Open the company file as Admin in single-user mode, run test.cmd, and choose 'Yes, always; allow access even if QuickBooks is not running'. Details: " + $msg)
      exit 3
    }
    [Console]::Error.WriteLine("Couldn't open the QuickBooks company file. Check the companyFile path in config.json, and that nobody has it open in single-user mode. Details: " + $msg)
    exit 2
  }

  $response = $null
  $rs = $null
  $lastError = ""
  # Newest format QuickBooks 2015 understands first, then an older one.
  foreach ($version in @("13.0", "8.0")) {
    try {
      $response = $rp.ProcessRequest($ticket, (Build-Request $version))
      $rs = ([xml]$response).QBXML.QBXMLMsgsRs.ItemInventoryQueryRs
      if ($rs -ne $null) { break }
    } catch {
      $lastError = $_.Exception.Message
    }
  }

  if ($rs -eq $null) {
    [Console]::Error.WriteLine("QuickBooks returned an unexpected answer. " + $lastError)
    exit 4
  }
  $code = [int]$rs.statusCode
  # 0 = ok, 1 = query matched nothing (empty list is still a valid answer)
  if ($code -ne 0 -and $code -ne 1) {
    [Console]::Error.WriteLine("QuickBooks error " + $code + ": " + $rs.statusMessage)
    exit 4
  }

  [System.IO.File]::WriteAllText($OutFile, $response, (New-Object System.Text.UTF8Encoding($false)))
  exit 0
} finally {
  if ($rp -ne $null) {
    if ($ticket -ne $null) { try { $rp.EndSession($ticket) } catch {} }
    try { $rp.CloseConnection() } catch {}
  }
}
