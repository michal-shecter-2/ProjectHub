SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.Users', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Users (
    id int IDENTITY PRIMARY KEY,
    username nvarchar(100) COLLATE Latin1_General_100_CI_AS NOT NULL UNIQUE,
    passwordHash nvarchar(500) NOT NULL,
    role varchar(10) NOT NULL CHECK (role IN ('Admin','Editor','Viewer')),
    active bit NOT NULL DEFAULT 1,
    authVersion int NOT NULL DEFAULT 0
  );
  CREATE TABLE dbo.Sessions (
    sid nvarchar(128) PRIMARY KEY,
    payload nvarchar(max) NOT NULL,
    expiresAt datetime2 NOT NULL,
    userId int NULL REFERENCES dbo.Users(id)
  );
  CREATE INDEX IX_Sessions_ExpiresAt ON dbo.Sessions(expiresAt);
  CREATE INDEX IX_Sessions_UserId ON dbo.Sessions(userId);
  CREATE TABLE dbo.Categories (
    id int IDENTITY PRIMARY KEY,
    name nvarchar(100) NOT NULL UNIQUE
  );
  INSERT dbo.Categories(name) VALUES (N'Desktop'), (N'Web'), (N'DevOps'), (N'פרויקטים');
  CREATE TABLE dbo.Projects (
    id int IDENTITY PRIMARY KEY,
    name nvarchar(250) NOT NULL,
    categoryId int NOT NULL REFERENCES dbo.Categories(id),
    domain nvarchar(250) NULL,
    description nvarchar(max) NULL,
    technologies nvarchar(max) NULL,
    contact nvarchar(250) NULL,
    year int NULL,
    archived bit NOT NULL DEFAULT 0,
    updatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
    version rowversion NOT NULL
  );
  CREATE INDEX IX_Projects_List ON dbo.Projects(archived, updatedAt DESC, id DESC);
  CREATE TABLE dbo.Tags (
    id int IDENTITY PRIMARY KEY,
    name nvarchar(100) NOT NULL,
    normalized nvarchar(100) COLLATE Latin1_General_100_BIN2 NOT NULL UNIQUE
  );
  CREATE TABLE dbo.ProjectTags (
    projectId int NOT NULL REFERENCES dbo.Projects(id),
    tagId int NOT NULL REFERENCES dbo.Tags(id),
    PRIMARY KEY(projectId, tagId)
  );
  CREATE INDEX IX_ProjectTags_Tag ON dbo.ProjectTags(tagId, projectId);
  CREATE TABLE dbo.ImportFiles (
    hash char(64) PRIMARY KEY,
    importedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
  CREATE TABLE dbo.ImportRows (
    fileHash char(64) NOT NULL REFERENCES dbo.ImportFiles(hash),
    sheet nvarchar(31) NOT NULL,
    rowNumber int NOT NULL,
    projectId int NOT NULL REFERENCES dbo.Projects(id),
    PRIMARY KEY(fileHash, sheet, rowNumber)
  );
  CREATE TABLE dbo.Audit (
    id bigint IDENTITY PRIMARY KEY,
    actorId int NOT NULL REFERENCES dbo.Users(id),
    action varchar(30) NOT NULL,
    entityId int NULL,
    createdAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
END;
COMMIT;
