const fs = require("fs");
const path = require("path");
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withInfoPlist,
} = require("expo/config-plugins");

const PINNED_DOMAIN = "soulmate-server-kx0e.onrender.com";
const PIN_EXPIRATION = "2028-01-01";
// Live-verified SPKI SHA-256 hashes for soulmate-server-kx0e.onrender.com CA chain:
// WE1 intermediate, GTS Root R4, GlobalSign Root CA
const CA_SPKI_PINS = [
  "kIdp6NNEd8wsugYyyIYFsi1ylMCED3hZbSR8ZFsa/A4=",
  "mEflZT5enoR1FuXLgYYGqnVEoZvmf9c2bVBpiOjYQ0c=",
  "K87oWBWM9UZfyddvDfoxL+8lpNyoUB2ptGtn0fv6G2Q=",
];

function buildNetworkSecurityXml() {
  const pinLines = CA_SPKI_PINS.map(
    (pin) => `      <pin digest="SHA-256">${pin}</pin>`
  ).join("\n");

  return `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors>
      <certificates src="system" />
    </trust-anchors>
  </base-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="false">${PINNED_DOMAIN}</domain>
    <pin-set expiration="${PIN_EXPIRATION}">
${pinLines}
    </pin-set>
  </domain-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="true">localhost</domain>
    <domain includeSubdomains="true">10.0.2.2</domain>
    <domain includeSubdomains="true">127.0.0.1</domain>
  </domain-config>
</network-security-config>
`;
}

module.exports = function withTlsPinning(config) {
  // 1. Android Manifest: disable backups & attach networkSecurityConfig
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults?.manifest?.application?.[0];
    if (app && app.$) {
      app.$["android:allowBackup"] = "false";
      app.$["android:networkSecurityConfig"] = "@xml/network_security_config";
    }
    return cfg;
  });

  // 2. Android build.gradle: configure release keystore signing from env/gradle props
  config = withAppBuildGradle(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes("MYAPP_UPLOAD_STORE_FILE")) {
      contents = contents.replace(
        /signingConfigs\s*\{/,
        `signingConfigs {
        if (System.getenv("MYAPP_UPLOAD_STORE_FILE") || project.hasProperty("MYAPP_UPLOAD_STORE_FILE")) {
            release {
                storeFile file(System.getenv("MYAPP_UPLOAD_STORE_FILE") ?: MYAPP_UPLOAD_STORE_FILE)
                storePassword System.getenv("MYAPP_UPLOAD_STORE_PASSWORD") ?: MYAPP_UPLOAD_STORE_PASSWORD
                keyAlias System.getenv("MYAPP_UPLOAD_KEY_ALIAS") ?: MYAPP_UPLOAD_KEY_ALIAS
                keyPassword System.getenv("MYAPP_UPLOAD_KEY_PASSWORD") ?: MYAPP_UPLOAD_KEY_PASSWORD
            }
        }`
      );
      contents = contents.replace(
        /(release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
        `$1signingConfig (signingConfigs.findByName("release") ?: signingConfigs.debug)`
      );
      cfg.modResults.contents = contents;
    }
    return cfg;
  });

  // 3. Android res/xml/network_security_config.xml
  config = withDangerousMod(config, [
    "android",
    async (cfg) => {
      const xmlDir = path.join(
        cfg.modRequest.platformProjectRoot,
        "app/src/main/res/xml"
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(xmlDir, "network_security_config.xml"),
        buildNetworkSecurityXml(),
        "utf8"
      );
      return cfg;
    },
  ]);

  // 3. iOS Info.plist NSPinnedDomains
  config = withInfoPlist(config, (cfg) => {
    const ats = cfg.modResults.NSAppTransportSecurity || {};
    const pinnedDomains = ats.NSPinnedDomains || {};

    pinnedDomains[PINNED_DOMAIN] = {
      NSIncludesSubdomains: false,
      NSPinnedCAIdentities: CA_SPKI_PINS.map((pin) => ({
        "SPKI-SHA256-BASE64": pin,
      })),
    };

    cfg.modResults.NSAppTransportSecurity = {
      ...ats,
      NSPinnedDomains: pinnedDomains,
    };
    return cfg;
  });

  return config;
};
