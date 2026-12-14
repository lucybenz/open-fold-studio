const fs = require('node:fs');
const path = require('node:path');
const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');

module.exports = async ({ appOutDir, packager }) => {
  const name = packager.appInfo.productName;
  const filename = `${name}.exe`;
  const target = path.join(appOutDir, filename);
  const [major, minor, patch] = packager.appInfo.version.split('.').map(Number);
  const label = `${major}.${minor}`;
  const exe = NtExecutable.from(fs.readFileSync(target));
  const resources = NtExecutableResource.from(exe);
  const version = Resource.VersionInfo.fromEntries(resources.entries)[0];
  const [locale] = version.getAllLanguagesForStringValues();
  version.setFileVersion(major, minor, patch, 0, locale.lang);
  version.setProductVersion(major, minor, patch, 0, locale.lang);
  version.setStringValues(locale, {
    ProductName: name,
    FileDescription: name,
    CompanyName: name,
    InternalName: name,
    OriginalFilename: filename,
    ProductVersion: label,
    FileVersion: label,
    LegalCopyright: name,
  });
  version.outputToResourceEntries(resources.entries);
  const icon = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'icon.ico')));
  const group = resources.entries.find((entry) => entry.type === 14);
  Resource.IconGroupEntry.replaceIconsForResource(
    resources.entries,
    group?.id ?? 101,
    group?.lang ?? locale.lang,
    icon.icons.map((item) => item.data),
  );
  resources.outputResource(exe);
  fs.writeFileSync(target, Buffer.from(exe.generate()));
  for (const file of ['version', 'resources/default_app.asar'])
    fs.rmSync(path.join(appOutDir, file), { force: true });
};
