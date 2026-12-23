# DB Studio

**S2R Labs · Windows x64 · Version 1.3.1**

DB Studio is a desktop SQL client for working with several databases in one window. Open a table beside a query, paste a range from Excel, and review the changes before you commit.

[Download the Windows installer](https://github.com/Sarus1997/db-studio/raw/refs/heads/main/WindowsDesktop/Release/DBStudio-1.3.1-x64.msi) · [Installation](#installation) · [Try it with SQLite](#try-it-with-sqlite) · [Build from source](#build-from-source)

![DB Studio in dark mode with four stock values selected and their sum, average, minimum and maximum in the status bar](docs/images/workspace.png)

## What's new in 1.3.1

Switching back to an open table keeps your search, filters, page and scroll position. Tabs on the same connection share database and table metadata. Background tabs wait until you return before refreshing after edits.

Press **F5** to pick up changes made by another connection. In a SQL editor, F5 refreshes the object list and leaves your SQL untouched. Use **Ctrl+Enter** to run it again.

## Installation

1. Use **Windows 10 or 11, 64-bit**. The installer includes the .NET runtime. Install the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) if it is missing.
2. Download [DBStudio-1.3.1-x64.msi](https://github.com/Sarus1997/db-studio/raw/refs/heads/main/WindowsDesktop/Release/DBStudio-1.3.1-x64.msi). If you cloned this repository, the same file is in [WindowsDesktop/Release](WindowsDesktop/Release).
3. **This build is unsigned.** Check the file against the SHA-256 value below before running it. If the values differ, stop and download a fresh copy.
4. Close any running DB Studio windows. Run the MSI under your usual Windows account and open **DB Studio** from the Start menu. The per-user installation folder is `%LOCALAPPDATA%\Programs\DB Studio`.

Run this in PowerShell from the folder containing the download.

```powershell
Get-FileHash -Algorithm SHA256 .\DBStudio-1.3.1-x64.msi
```

Expected SHA-256

```text
4A998A0AC36C126968D27804127917871F3877C6F8222D262435479177747847
```

If Windows Installer reports another installation in progress, wait for it to finish and then retry. To upgrade, close the old version and run the newer MSI under the same account.

**Language** — If the app starts in Thai, open **Tools → การตั้งค่า → Language**, choose **en**, then reopen the app. Some messages are still in Thai.

## Try it with SQLite

You can reproduce the example above without running a database server.

1. Choose **Add server**, name the profile **Coffee shop**, and select **SQLite**.
2. Enter `:memory:` as the SQLite file and click **Connect**. This temporary database disappears when you disconnect.
3. Replace the editor contents with the following SQL. Press **Ctrl+Enter** and confirm the changes to this temporary database.

```sql
CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    product TEXT,
    category TEXT,
    price REAL,
    stock INTEGER
);

INSERT INTO products VALUES
    (1, 'Earl Grey',    'Tea',    4.25, 31),
    (2, 'Espresso',     'Coffee', 3.50, 28),
    (3, 'Matcha latte', 'Tea',    5.75, 16),
    (4, 'Cold brew',    'Coffee', 4.50, 42),
    (5, 'Jasmine',      'Tea',    4.00, 15),
    (6, 'Cappuccino',   'Coffee', 4.75, 18);
```

4. Open **products** in the sidebar. Select the first four values in **stock**. The status bar should show **SUM 117** and **AVG 29.25**.
5. Double-click a stock value, change it and save the cell. Click **Rollback** to undo the edit. Try again and click **Commit** to keep it for the rest of this session.

## Connect to a server

![Adding a MySQL or MariaDB connection to DB Studio](docs/images/connection.png)

1. Click **+ Server**, choose a database engine and enter the host, port, username and password. For MySQL or MariaDB, the usual port is `3306`. Leave **Database** empty to browse the databases available to your account.
2. Configure **SSL / TLS** as required by your server. For an SSH gateway, open **SSH tunnel** and choose password, private key or Pageant. Verify the host fingerprint with the server administrator before accepting it. SSH private keys belong in the SSH tab.
3. Under **Advanced**, choose Development, Testing or Production. Enable **Read Only** for browsing. Use a database account with restricted permissions for production access.
4. Click **Test connection**, then **Save profile** and **Connect**. Saving passwords in Windows Credential Manager is optional. Exported profiles omit passwords, private keys and startup scripts.

## Working with data

| Action | How to use it |
| --- | --- |
| Open another query | Press **Ctrl+T**. Drag tabs to reorder, right-click to pin, or middle-click an unpinned tab to close it. |
| Edit a range | Select a starting cell, paste with **Ctrl+V**, review the preview, then apply. Use **Undo** or **Redo** before committing. |
| Organize a MySQL table | Drag column headers or borders, right-click to freeze a column, and Shift-click headers to sort by multiple columns. |
| Find saved SQL | Open **Tools** for drafts, searchable SQL history and snippets. Opening a draft does not execute it. |
| Stop a query | Click **Stop** on the selected connection. Completed statements may already have taken effect. |
| Compare tables | In **Tools → Compare**, select the source and target. Review the generated INSERT and UPDATE statements before executing them. |

**Transactions are shared by all tabs on one connection.** Grid edits start a transaction automatically. Manually entered SQL starts in Auto mode. Click **Begin** before running changes you want to review, then **Commit** or **Rollback**. Some schema changes cannot be rolled back.

## Database support

| Engine | Available workflows |
| --- | --- |
| MySQL / MariaDB | Table browser, SQL, schema tools, ER diagrams, EXPLAIN, comparison and logical backup. Transactional grid editing requires InnoDB. |
| SQLite | SQL, table browsing, grid editing and backup of the main database. |
| PostgreSQL, SQL Server, Firebird | Connection profiles, object lists, SQL tabs and transaction controls. These drivers were not tested against live servers for this release. |

Editable results must identify one table and include its complete primary key. Joins and ambiguous results are read-only. Pasting updates existing visible rows. Data comparison supports up to 5,000 rows per side for compatible MySQL or MariaDB tables.

### Backup and restore

Finish any pending transaction and open **Tools → Backup / Restore**. Choose a new filename and protect the backup because the file is unencrypted.

- **SQLite** saves a `.sqlite` file. Restore into an empty main database.
- **MySQL / MariaDB** saves a `.s2rdb` archive of the selected database and accessible objects. Restore into an empty database with the original name. Only restore trusted archives because they contain executable SQL. A failed restore may leave partial changes.

Test a restore on a separate instance before relying on a backup.

## Build from source

The Windows desktop project lives in [WindowsDesktop](WindowsDesktop). It embeds the interface in [Studio/jsadmin](WindowsDesktop/Studio/jsadmin). The web files at the repository root are separate.

On Windows x64, install the .NET 10 SDK, Node.js 20 or newer, Git and PowerShell. The first build needs access to NuGet for packages and WiX.

```powershell
git clone https://github.com/Sarus1997/db-studio.git
Set-Location db-studio\WindowsDesktop
node --test Navigation.test.mjs
.\Build.ps1
```

The build writes the installer to `WindowsDesktop\Release`. For a signed build, configure SignTool, a code-signing certificate, `S2R_SIGN_THUMBPRINT` and `S2R_TIMESTAMP_URL`.

[Thai documentation](WindowsDesktop/README.md) · [Navigation notes in Thai](WindowsDesktop/DB-Studio-1.3.1.md)
