# Changelog

Maintained automatically by [semantic-release](https://github.com/semantic-release/semantic-release) from Conventional Commit messages. Releases up to and including **v0.57.2** are listed only on the [GitHub Releases page](https://github.com/mpilhlt/pdf-tei-editor/releases).

# [1.0.0-beta.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.101.0...v1.0.0-beta.1) (2026-12-21)

* feat!: start the 1.0 release series ([883eaa3](https://github.com/mpilhlt/pdf-tei-editor/commit/883eaa35e9350169aa9ecf68abfd096d78bf331b))

### Bug Fixes

* **deps:** resolve 24 open Dependabot alerts ([13e9195](https://github.com/mpilhlt/pdf-tei-editor/commit/13e919546f6a98abac8999bab2a9f0adadc06185))
* **info:** open the About page from the login dialog's About button ([b8eb209](https://github.com/mpilhlt/pdf-tei-editor/commit/b8eb209ce6a3598698ed5e1e5cddfb29a0ebe013))

### BREAKING CHANGES

* The major version marks the first beta of PDF-TEI-Editor 1.0. There are no incompatible changes since 0.101.0: upgrading from 0.101.0 needs no migration and no configuration changes. Installations older than 0.101.0 should read the release notes of the versions in between first.

# [0.101.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.100.0...v0.101.0) (2026-12-19)

### Bug Fixes

* **auth:** clear xpath from state and URL on logout ([#1226](https://github.com/mpilhlt/pdf-tei-editor/issues/1226)) ([e1dd0cf](https://github.com/mpilhlt/pdf-tei-editor/commit/e1dd0cf0cc1e187693d7f8b252d06395674d1d03)), closes [#1211](https://github.com/mpilhlt/pdf-tei-editor/issues/1211)
* **backup-restore:** archive a snapshot of the data instead of live files ([#1218](https://github.com/mpilhlt/pdf-tei-editor/issues/1218)) ([56f228f](https://github.com/mpilhlt/pdf-tei-editor/commit/56f228f062973038db35a86754cfcbb195e9b7e1)), closes [#1217](https://github.com/mpilhlt/pdf-tei-editor/issues/1217) [#1217](https://github.com/mpilhlt/pdf-tei-editor/issues/1217)
* **deploy:** publish container ports on 127.0.0.1 by default ([#1250](https://github.com/mpilhlt/pdf-tei-editor/issues/1250)) ([49bc9f9](https://github.com/mpilhlt/pdf-tei-editor/commit/49bc9f9bfcec59191f1444d76b02281471da05b4))
* **deps:** bump fastapi-jobqueue to v0.4.1 (database is locked on first start) ([#1279](https://github.com/mpilhlt/pdf-tei-editor/issues/1279)) ([3dc38f3](https://github.com/mpilhlt/pdf-tei-editor/commit/3dc38f3d80fcfefb980fcb265b8baa9f1ec19f37)), closes [#1276](https://github.com/mpilhlt/pdf-tei-editor/issues/1276)
* **docker:** the demo image has all plugins and allows installing more ([#1271](https://github.com/mpilhlt/pdf-tei-editor/issues/1271)) ([7b39322](https://github.com/mpilhlt/pdf-tei-editor/commit/7b3932261f93d0d6414b03b9605f71b98b9eaecd))
* **docker:** the image contains package.json, so plugin version requirements are checked ([#1278](https://github.com/mpilhlt/pdf-tei-editor/issues/1278)) ([98fed11](https://github.com/mpilhlt/pdf-tei-editor/commit/98fed111d3eec33903c86f4f74c1fd64710a2ab4)), closes [#1275](https://github.com/mpilhlt/pdf-tei-editor/issues/1275)
* **files:** keep concurrent standOff contributions when an annotator saves ([072319d](https://github.com/mpilhlt/pdf-tei-editor/commit/072319d9708ea800a4cb8c987dbff95d4994a379)), closes [#1214](https://github.com/mpilhlt/pdf-tei-editor/issues/1214)
* **plugins:** confirm and prompt dialogs of plugin pages failed with "text is not a function" ([#1269](https://github.com/mpilhlt/pdf-tei-editor/issues/1269)) ([5f8a13a](https://github.com/mpilhlt/pdf-tei-editor/commit/5f8a13a59de8177a18326c1e868a1eede9f31b0c))
* **review:** refuse review marks saved against a changed document text ([#1216](https://github.com/mpilhlt/pdf-tei-editor/issues/1216)) ([a104147](https://github.com/mpilhlt/pdf-tei-editor/commit/a1041473e23568450332fc79f118cff26b8ed846)), closes [#1214](https://github.com/mpilhlt/pdf-tei-editor/issues/1214)
* **tests:** honour --port in the E2E runner and see servers on ::1 ([#1257](https://github.com/mpilhlt/pdf-tei-editor/issues/1257)) ([16d0860](https://github.com/mpilhlt/pdf-tei-editor/commit/16d086088ea7b0ca3926357ba54dba22449f7b69))

### Features

* **files:** verify version histories with the revision hash chain ([#1238](https://github.com/mpilhlt/pdf-tei-editor/issues/1238)) ([7bdab36](https://github.com/mpilhlt/pdf-tei-editor/commit/7bdab367a8f066e976bd6581ac2bde165bd2fd29)), closes [#207](https://github.com/mpilhlt/pdf-tei-editor/issues/207) [#207](https://github.com/mpilhlt/pdf-tei-editor/issues/207)
* **gc:** delete old migration backups and restore snapshots ([#1223](https://github.com/mpilhlt/pdf-tei-editor/issues/1223)) ([4fb438f](https://github.com/mpilhlt/pdf-tei-editor/commit/4fb438f1307a30684326d69400846190246c967d)), closes [#1217](https://github.com/mpilhlt/pdf-tei-editor/issues/1217) [#1217](https://github.com/mpilhlt/pdf-tei-editor/issues/1217) [#1219](https://github.com/mpilhlt/pdf-tei-editor/issues/1219)
* **i18n:** add French translation (draft) ([#1281](https://github.com/mpilhlt/pdf-tei-editor/issues/1281)) ([8073270](https://github.com/mpilhlt/pdf-tei-editor/commit/8073270e1532d20c4d2642c81da744cecb51bf86))
* **i18n:** catalog check and pseudo-locale ([#1233](https://github.com/mpilhlt/pdf-tei-editor/issues/1233)) ([edc2062](https://github.com/mpilhlt/pdf-tei-editor/commit/edc2062a28766abd3ec758d4243140d3e21dbede)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** catalog sources, review status and instance catalogs for translation tools ([#1262](https://github.com/mpilhlt/pdf-tei-editor/issues/1262)) ([763c53a](https://github.com/mpilhlt/pdf-tei-editor/commit/763c53a826db2f878713544ae0cceb9c7a5b35da)), closes [#1261](https://github.com/mpilhlt/pdf-tei-editor/issues/1261) [#1261](https://github.com/mpilhlt/pdf-tei-editor/issues/1261)
* **i18n:** check and render the catalogs of plugins outside the repository ([#1253](https://github.com/mpilhlt/pdf-tei-editor/issues/1253)) ([5eb7f81](https://github.com/mpilhlt/pdf-tei-editor/commit/5eb7f81c01c8f319ad1f7d586660373101aacf06)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** close gaps in the translation hooks for plugins ([#1263](https://github.com/mpilhlt/pdf-tei-editor/issues/1263)) ([2dc5047](https://github.com/mpilhlt/pdf-tei-editor/commit/2dc50477a5e947b9da1e9b44540cfd412195ea8c)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** coded progress texts, data-i18n-params and translated enhancement errors ([#1258](https://github.com/mpilhlt/pdf-tei-editor/issues/1258)) ([edeba02](https://github.com/mpilhlt/pdf-tei-editor/commit/edeba022309cd4c8555c065a2dd7c2a562977d3d)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** format dates, times and numbers in the interface locale ([#1234](https://github.com/mpilhlt/pdf-tei-editor/issues/1234)) ([ee75138](https://github.com/mpilhlt/pdf-tei-editor/commit/ee751387c8a018c8d6eaee33831aa7ce99887ac8)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** language chooser, user preference and Shoelace translations ([#1231](https://github.com/mpilhlt/pdf-tei-editor/issues/1231)) ([8ec34d4](https://github.com/mpilhlt/pdf-tei-editor/commit/8ec34d4a8efb734c6eb27117e84f350fb1ead2e7)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translatable server messages and server catalogs ([#1232](https://github.com/mpilhlt/pdf-tei-editor/issues/1232)) ([27764bf](https://github.com/mpilhlt/pdf-tei-editor/commit/27764bfc9a03a45c1993c7275676f268cff561a1)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate coded errors and results of backend plugins ([#1254](https://github.com/mpilhlt/pdf-tei-editor/issues/1254)) ([3595e42](https://github.com/mpilhlt/pdf-tei-editor/commit/3595e42ea0b575b09b19d8030f06ca0caf5b3d4b)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate job progress phases and job API errors ([#1249](https://github.com/mpilhlt/pdf-tei-editor/issues/1249)) ([e56ff97](https://github.com/mpilhlt/pdf-tei-editor/commit/e56ff97fdd34523bca1ab5ba3acd0715e57ff150)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate ocrmypdf engine texts, lock notices and plugin status reasons ([#1248](https://github.com/mpilhlt/pdf-tei-editor/issues/1248)) ([0c71fdc](https://github.com/mpilhlt/pdf-tei-editor/commit/0c71fdc37bf7a1df93538173804fdb3505347a06)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate texts that the core and backend plugins register ([#1259](https://github.com/mpilhlt/pdf-tei-editor/issues/1259)) ([bdb113b](https://github.com/mpilhlt/pdf-tei-editor/commit/bdb113b3e83ef96500eeff15351509e1dee2f81b)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate the admin plugins ([#1244](https://github.com/mpilhlt/pdf-tei-editor/issues/1244)) ([fa1d3ef](https://github.com/mpilhlt/pdf-tei-editor/commit/fa1d3efc96eb0de7eb40e587aa8a6723e9499fa4)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate the backend plugins ([#1245](https://github.com/mpilhlt/pdf-tei-editor/issues/1245)) ([87f719c](https://github.com/mpilhlt/pdf-tei-editor/commit/87f719c633b3a51c9ca956ed9c1956dbc24b9267)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate the core modules and the manual and guide windows ([#1240](https://github.com/mpilhlt/pdf-tei-editor/issues/1240)) ([001589f](https://github.com/mpilhlt/pdf-tei-editor/commit/001589f929249a082300878b258487f1eb4141ec)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate the editor plugins ([#1241](https://github.com/mpilhlt/pdf-tei-editor/issues/1241)) ([0e5dc44](https://github.com/mpilhlt/pdf-tei-editor/commit/0e5dc44c5e4353a05843ec43578fad44f76f2713)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate the files plugins ([#1243](https://github.com/mpilhlt/pdf-tei-editor/issues/1243)) ([1a9ef50](https://github.com/mpilhlt/pdf-tei-editor/commit/1a9ef50a3cdeffc96505039379ad330ee43f0314)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate the fixed texts of the upload components ([#1260](https://github.com/mpilhlt/pdf-tei-editor/issues/1260)) ([66b14f5](https://github.com/mpilhlt/pdf-tei-editor/commit/66b14f5196afe891af1390274cb32e6b5a94d283)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translate the review plugins ([#1242](https://github.com/mpilhlt/pdf-tei-editor/issues/1242)) ([c71085b](https://github.com/mpilhlt/pdf-tei-editor/commit/c71085b04a7665ab8f4db1fbea57b22c5ddba48a)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translated pages of the user manual ([#1235](https://github.com/mpilhlt/pdf-tei-editor/issues/1235)) ([076fab8](https://github.com/mpilhlt/pdf-tei-editor/commit/076fab8908401846c27742feab389bb0b2bdebbf)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **i18n:** translation runtime, catalog build step and template markers ([#1230](https://github.com/mpilhlt/pdf-tei-editor/issues/1230)) ([701c0e5](https://github.com/mpilhlt/pdf-tei-editor/commit/701c0e51aed6883bce36ee84fa638d9032b2a8a6)), closes [#1227](https://github.com/mpilhlt/pdf-tei-editor/issues/1227)
* **jobs:** translatable job messages with fastapi-jobqueue v0.3.0 ([#1237](https://github.com/mpilhlt/pdf-tei-editor/issues/1237)) ([73c1b45](https://github.com/mpilhlt/pdf-tei-editor/commit/73c1b45a7e32211ea562959efcde931a54db1db9))
* **plugins:** generic GitHub pull request helper in the plugin API ([#1267](https://github.com/mpilhlt/pdf-tei-editor/issues/1267)) ([33ef874](https://github.com/mpilhlt/pdf-tei-editor/commit/33ef8749efab283dfa792e7982d6d06492e52597)), closes [#1261](https://github.com/mpilhlt/pdf-tei-editor/issues/1261)

# [0.100.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.99.0...v0.100.0) (2026-12-13)

### Bug Fixes

* always create a new file when saving a new version ([#1165](https://github.com/mpilhlt/pdf-tei-editor/issues/1165)) ([9b17fb3](https://github.com/mpilhlt/pdf-tei-editor/commit/9b17fb3662c03ed1879f790b5c72abb4810ef292)), closes [#1079](https://github.com/mpilhlt/pdf-tei-editor/issues/1079) [#305](https://github.com/mpilhlt/pdf-tei-editor/issues/305) [#362](https://github.com/mpilhlt/pdf-tei-editor/issues/362)
* authenticate event streams with single-use tokens instead of session ids in URLs ([#1167](https://github.com/mpilhlt/pdf-tei-editor/issues/1167)) ([b593d30](https://github.com/mpilhlt/pdf-tei-editor/commit/b593d305ef500b135b8cad6787d5ba82d281053a)), closes [#783](https://github.com/mpilhlt/pdf-tei-editor/issues/783) [#308](https://github.com/mpilhlt/pdf-tei-editor/issues/308)
* **authentication:** native login form so password managers find the fields ([#1180](https://github.com/mpilhlt/pdf-tei-editor/issues/1180)) ([f5ff4f6](https://github.com/mpilhlt/pdf-tei-editor/commit/f5ff4f684daeaa1b97adf0d72de8a835f7ede9a4)), closes [#1179](https://github.com/mpilhlt/pdf-tei-editor/issues/1179)
* **deploy:** harden the generated nginx configuration ([#1168](https://github.com/mpilhlt/pdf-tei-editor/issues/1168)) ([c7663d2](https://github.com/mpilhlt/pdf-tei-editor/commit/c7663d26dc3ade410189a81035b00faa6d9435ba)), closes [#1140](https://github.com/mpilhlt/pdf-tei-editor/issues/1140) [#304](https://github.com/mpilhlt/pdf-tei-editor/issues/304)
* **docker:** give the demo user access to the demo document ([#1189](https://github.com/mpilhlt/pdf-tei-editor/issues/1189)) ([8417cb3](https://github.com/mpilhlt/pdf-tei-editor/commit/8417cb3134ac96d7b152c51143d89e87cd95ca63)), closes [#67](https://github.com/mpilhlt/pdf-tei-editor/issues/67) [#1183](https://github.com/mpilhlt/pdf-tei-editor/issues/1183)
* **file-drawer:** label filter lists only expanded collections with matching documents ([#1203](https://github.com/mpilhlt/pdf-tei-editor/issues/1203)) ([5b98e54](https://github.com/mpilhlt/pdf-tei-editor/commit/5b98e54a6d158e3f17fab6acda52c7bd7537eef1)), closes [#409](https://github.com/mpilhlt/pdf-tei-editor/issues/409)
* open the header metadata editor read-only in read-only documents ([#1166](https://github.com/mpilhlt/pdf-tei-editor/issues/1166)) ([62f8fd4](https://github.com/mpilhlt/pdf-tei-editor/commit/62f8fd4092812e5fd0cf852b164dfa13e72cb91c)), closes [#1164](https://github.com/mpilhlt/pdf-tei-editor/issues/1164) [#1164](https://github.com/mpilhlt/pdf-tei-editor/issues/1164)
* rename "View XSL Transformations" to views and formats, keep its tooltip off the open menu ([#1194](https://github.com/mpilhlt/pdf-tei-editor/issues/1194)) ([ca4a0b7](https://github.com/mpilhlt/pdf-tei-editor/commit/ca4a0b7578c71c1763a2e26ce7841bdafaf11d51)), closes [#1171](https://github.com/mpilhlt/pdf-tei-editor/issues/1171)

### Features

* **backend-plugins:** plugin pages open other endpoints in the result dialog, with a Back button ([#1198](https://github.com/mpilhlt/pdf-tei-editor/issues/1198)) ([733d9a3](https://github.com/mpilhlt/pdf-tei-editor/commit/733d9a3263959f8858f8987aa6e53e45d7ff102c)), closes [#484](https://github.com/mpilhlt/pdf-tei-editor/issues/484)
* **backend-plugins:** serve jQuery and DataTables locally instead of from CDNs ([#1201](https://github.com/mpilhlt/pdf-tei-editor/issues/1201)) ([7447813](https://github.com/mpilhlt/pdf-tei-editor/commit/7447813e482ee1284f78481f309a42c46bc82dbc)), closes [#1197](https://github.com/mpilhlt/pdf-tei-editor/issues/1197)
* **document-actions:** confirm before creating a new version from an outdated version ([#1202](https://github.com/mpilhlt/pdf-tei-editor/issues/1202)) ([0a0dc67](https://github.com/mpilhlt/pdf-tei-editor/commit/0a0dc67adacea8ff85b5164ceed688ebde78dbea)), closes [#205](https://github.com/mpilhlt/pdf-tei-editor/issues/205)
* **files:** trash for deleted files with restore and purge ([#1196](https://github.com/mpilhlt/pdf-tei-editor/issues/1196)) ([fa006be](https://github.com/mpilhlt/pdf-tei-editor/commit/fa006be97654169c92344c780a4835186a550724)), closes [#126](https://github.com/mpilhlt/pdf-tei-editor/issues/126)
* **import-export:** name the gold directory of export ZIPs gold/ instead of tei/ ([#1181](https://github.com/mpilhlt/pdf-tei-editor/issues/1181)) ([3c126fc](https://github.com/mpilhlt/pdf-tei-editor/commit/3c126fcd6e765914a657b100ed5bd3a328d38c55)), closes [#266](https://github.com/mpilhlt/pdf-tei-editor/issues/266)
* remove Flask leftovers and legacy file API models ([#1182](https://github.com/mpilhlt/pdf-tei-editor/issues/1182)) ([2529af7](https://github.com/mpilhlt/pdf-tei-editor/commit/2529af7d790a4ab2440537d04156fbdc374fe689)), closes [#177](https://github.com/mpilhlt/pdf-tei-editor/issues/177)
* replace native alert/confirm/prompt with non-blocking dialogs ([#1193](https://github.com/mpilhlt/pdf-tei-editor/issues/1193)) ([2ead2ab](https://github.com/mpilhlt/pdf-tei-editor/commit/2ead2abdc2a30d184c099b2ad10fe161f5141bfe)), closes [#312](https://github.com/mpilhlt/pdf-tei-editor/issues/312)
* splash screen on the first load of the app ([#1185](https://github.com/mpilhlt/pdf-tei-editor/issues/1185)) ([7e45bc5](https://github.com/mpilhlt/pdf-tei-editor/commit/7e45bc51fedc4fcccb896fc2437e998479dbc890)), closes [#1184](https://github.com/mpilhlt/pdf-tei-editor/issues/1184) [#1184](https://github.com/mpilhlt/pdf-tei-editor/issues/1184)
* splash screen stays at least 5 s ([#1191](https://github.com/mpilhlt/pdf-tei-editor/issues/1191)) ([5afb163](https://github.com/mpilhlt/pdf-tei-editor/commit/5afb163f40bdab7506f989919de9fbbf8deb1638))
* squash DB migrations m001-m015 into a v1 baseline schema ([#1190](https://github.com/mpilhlt/pdf-tei-editor/issues/1190)) ([8468302](https://github.com/mpilhlt/pdf-tei-editor/commit/8468302d63e103bbca4eaaae687573446e8d14a3)), closes [pre-#666](https://github.com/pre-/issues/666) [#1188](https://github.com/mpilhlt/pdf-tei-editor/issues/1188)
* **tei:** keep bibliographic data only in sourceDesc/biblStruct, migrate away from editionStmt ([#1183](https://github.com/mpilhlt/pdf-tei-editor/issues/1183)) ([8c85006](https://github.com/mpilhlt/pdf-tei-editor/commit/8c850066087f21f8d5a793f7fc8f781f4bbb5b1a)), closes [#352](https://github.com/mpilhlt/pdf-tei-editor/issues/352)

# [0.99.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.98.2...v0.99.0) (2026-12-11)

### Bug Fixes

* **build:** serve third-party files from /third-party/ instead of /vendor/ ([#1145](https://github.com/mpilhlt/pdf-tei-editor/issues/1145)) ([98801ed](https://github.com/mpilhlt/pdf-tei-editor/commit/98801ed89c723351bd316d9ad15962942aff154c))
* **build:** ship the complete Shoelace icon set ([#1146](https://github.com/mpilhlt/pdf-tei-editor/issues/1146)) ([957fadd](https://github.com/mpilhlt/pdf-tei-editor/commit/957fadd07812c079adbb58bd9bba883b119d1d0e))
* download the PDF and its print copy with the session of the tab ([#1153](https://github.com/mpilhlt/pdf-tei-editor/issues/1153)) ([441784d](https://github.com/mpilhlt/pdf-tei-editor/commit/441784d71bf85a9b25495b9ce414b93b57060c10))
* integrated caret on the upload split button and "Document from images" dialog after the concept ([#1152](https://github.com/mpilhlt/pdf-tei-editor/issues/1152)) ([4ef3c2d](https://github.com/mpilhlt/pdf-tei-editor/commit/4ef3c2dafbffc541c01eef6f7541ce0a0baf290a))
* page labels loaded from a draft show in the photographs table ([#1154](https://github.com/mpilhlt/pdf-tei-editor/issues/1154)) ([1ec7659](https://github.com/mpilhlt/pdf-tei-editor/commit/1ec7659ed8a3c5d105bbe74cd6b64446dacd9162))
* **rbac:** validate project config overrides and show key descriptions ([712883d](https://github.com/mpilhlt/pdf-tei-editor/commit/712883df395d7898aea19e78a858d3321ddb795a)), closes [#1104](https://github.com/mpilhlt/pdf-tei-editor/issues/1104)
* scan schema declarations without backtracking regexes, plain grep in the backend test runner ([#1161](https://github.com/mpilhlt/pdf-tei-editor/issues/1161)) ([7578de8](https://github.com/mpilhlt/pdf-tei-editor/commit/7578de8bd94fb48e9896cb2df7dc0e08b04df5ff))
* **test:** check wildcard [@test](https://github.com/test)Covers targets before directory targets ([832f97d](https://github.com/mpilhlt/pdf-tei-editor/commit/832f97df264b0436504003a266dbb71b2865dc2b)), closes [#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113)
* **test:** keep test fixtures free of plugin names, replace every * in aliases ([3910485](https://github.com/mpilhlt/pdf-tei-editor/commit/39104854f89c6ded0bfa856ede3307bc8bf7c82d)), closes [#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113)
* **test:** match [@test](https://github.com/test)Covers file targets exactly in the smart runner ([8bf356c](https://github.com/mpilhlt/pdf-tei-editor/commit/8bf356cb228c576adee8b677081602445dff927e)), closes [#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113)

### Features

* add clear button to the "Compare with version" selectbox ([e1f49dc](https://github.com/mpilhlt/pdf-tei-editor/commit/e1f49dcfe05641e3cea81803df3a1126bdf16a86)), closes [#1111](https://github.com/mpilhlt/pdf-tei-editor/issues/1111)
* **build:** frontend layout with app/public, app/dist and app/src/generated ([#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113) phase 4) ([#1125](https://github.com/mpilhlt/pdf-tei-editor/issues/1125)) ([bcbcf6c](https://github.com/mpilhlt/pdf-tei-editor/commit/bcbcf6c3ecc43368bd02ce80358552fceacc7fad))
* **build:** generated plugin list ([#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113) phase 7) ([#1129](https://github.com/mpilhlt/pdf-tei-editor/issues/1129)) ([53801ec](https://github.com/mpilhlt/pdf-tei-editor/commit/53801ec8e8d034d43d71b9270bd155ebd2ef9939))
* **build:** generators accept the plugin folder layout ([#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113) phase 5) ([#1126](https://github.com/mpilhlt/pdf-tei-editor/issues/1126)) ([8cfc11d](https://github.com/mpilhlt/pdf-tei-editor/commit/8cfc11da0a2fa4d83d6f48ff9442c82abf6143d2))
* **ci:** plugin isolation job, nightly removal, layout reference ([#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113) phase 10) ([#1133](https://github.com/mpilhlt/pdf-tei-editor/issues/1133)) ([e159da4](https://github.com/mpilhlt/pdf-tei-editor/commit/e159da48c45bacd8bb32c6a5b15f98f4e4eb7e42))
* **config:** declare value formats with key.format metadata ([1b970a0](https://github.com/mpilhlt/pdf-tei-editor/commit/1b970a0d3742f2dadfda581e68e8423148646c1a)), closes [#1104](https://github.com/mpilhlt/pdf-tei-editor/issues/1104)
* **config:** make quotes optional in regex-list values ([9da5667](https://github.com/mpilhlt/pdf-tei-editor/commit/9da5667c3e2e7506a42e560c06527606802d06a7)), closes [#1104](https://github.com/mpilhlt/pdf-tei-editor/issues/1104)
* **config:** update config metadata from defaults on startup ([b34cc9b](https://github.com/mpilhlt/pdf-tei-editor/commit/b34cc9bb3f75568730647a76e27b8880c40f8575)), closes [#1104](https://github.com/mpilhlt/pdf-tei-editor/issues/1104)
* **css:** layered stylesheets ([#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113) phase 9) ([#1132](https://github.com/mpilhlt/pdf-tei-editor/issues/1132)) ([3e8e492](https://github.com/mpilhlt/pdf-tei-editor/commit/3e8e4923f948bf1a40b9415a2abba35962dbe1ee))
* **extraction:** offer the models with the capabilities an extractor needs ([#1148](https://github.com/mpilhlt/pdf-tei-editor/issues/1148)) ([d7c9059](https://github.com/mpilhlt/pdf-tei-editor/commit/d7c905952d11e8d3b1782132c48cd29014021537))
* generic "Document from images" dialog, form attributes and plugin helpers from the archival upload ([#1150](https://github.com/mpilhlt/pdf-tei-editor/issues/1150)) ([aeecf80](https://github.com/mpilhlt/pdf-tei-editor/commit/aeecf80f3d42c6357c8ec6c353ed3abaeb07e685))
* metadata field registry with PDF/TEI sync and a header editor driven by it ([#1147](https://github.com/mpilhlt/pdf-tei-editor/issues/1147)) ([ae8dc51](https://github.com/mpilhlt/pdf-tei-editor/commit/ae8dc51115584b8e0224d334fcfed5ce0edc6a0f))
* PDFs from images, upload methods and copies for printing ([#1149](https://github.com/mpilhlt/pdf-tei-editor/issues/1149)) ([12fa35d](https://github.com/mpilhlt/pdf-tei-editor/commit/12fa35d61d86a71a9ba083c94d1bd321cb9ed85b))
* **plugins:** dependency kinds and order-independent contributions ([#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113) phase 1) ([#1118](https://github.com/mpilhlt/pdf-tei-editor/issues/1118)) ([1c5f321](https://github.com/mpilhlt/pdf-tei-editor/commit/1c5f3213cbeaf1c9415e790611a8fa2ea6a2d4b4)), closes [#229](https://github.com/mpilhlt/pdf-tei-editor/issues/229)
* **plugins:** plugin boundaries — decoupling, plugin-deps.json, boundary check ([#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113) phase 3) ([#1124](https://github.com/mpilhlt/pdf-tei-editor/issues/1124)) ([926fcfd](https://github.com/mpilhlt/pdf-tei-editor/commit/926fcfd5eb10a2a7e8b32d6846858f98f1eb91e8)), closes [#229](https://github.com/mpilhlt/pdf-tei-editor/issues/229)
* **plugins:** startup lifecycle phases instead of StartPlugin ([#1113](https://github.com/mpilhlt/pdf-tei-editor/issues/1113) phase 2) ([#1123](https://github.com/mpilhlt/pdf-tei-editor/issues/1123)) ([3695431](https://github.com/mpilhlt/pdf-tei-editor/commit/36954315a237da9085051d49b31de424864e76a0)), closes [#229](https://github.com/mpilhlt/pdf-tei-editor/issues/229)

## [0.98.2](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.98.1...v0.98.2) (2026-12-05)

### Bug Fixes

* **file-selection:** keep variant info tooltips from closing the listbox ([8f0734a](https://github.com/mpilhlt/pdf-tei-editor/commit/8f0734a77616d6111361aa272d21d958ff227e61))

## [0.98.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.98.0...v0.98.1) (2026-12-05)

### Bug Fixes

* **config:** apply project config overrides after page reload and before reading values ([955baba](https://github.com/mpilhlt/pdf-tei-editor/commit/955baba1e744ccef5cc63cfc4cf1d48af9445069))
* **rbac-manager:** keep focus while editing a config override ([3563dc4](https://github.com/mpilhlt/pdf-tei-editor/commit/3563dc4de70edcf6178c49a07af8c9e4366ceafe))

# [0.98.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.97.0...v0.98.0) (2026-12-05)

### Bug Fixes

* **toolbar:** re-render menu items when a task menu returns to its group ([9d5a016](https://github.com/mpilhlt/pdf-tei-editor/commit/9d5a016c19b70f24b7ca943ba6fdb4c7a1b64b75))

### Features

* **extraction:** labels, descriptions and extractor groups in the Model Variant menu ([f80bf24](https://github.com/mpilhlt/pdf-tei-editor/commit/f80bf24641eac940f8a2e911d358e6914951d28a))
* **extraction:** show variant descriptions in an info icon tooltip ([0292d28](https://github.com/mpilhlt/pdf-tei-editor/commit/0292d2870f7d6e9ba93e637de68261bf6cb760ec))
* **file-selection:** filter the Model Variant selectbox by config regexes ([4612e77](https://github.com/mpilhlt/pdf-tei-editor/commit/4612e77f214d8a23d90d0ae12f741b7d61ced437))
* **inference:** favorite models in the inference menu, stored per user ([58e67a0](https://github.com/mpilhlt/pdf-tei-editor/commit/58e67a08a2b372e1d4668477a5594b6fb911f0fb)), closes [#1085](https://github.com/mpilhlt/pdf-tei-editor/issues/1085)
* **llm:** export report_attempt and MeteredProvider in the plugin API ([7046198](https://github.com/mpilhlt/pdf-tei-editor/commit/70461980fa455732d115b5e46906d5439c6416c5)), closes [#1012](https://github.com/mpilhlt/pdf-tei-editor/issues/1012)
* **llm:** record inference usage and show it in the inference-usage plugin ([7dd4a12](https://github.com/mpilhlt/pdf-tei-editor/commit/7dd4a12cfcb330c827b934d4bf4ce928d5f280b2)), closes [#1012](https://github.com/mpilhlt/pdf-tei-editor/issues/1012)
* **toolbar:** task menus AI tools, Tools, Reports and an Admin menu ([b4e1fbc](https://github.com/mpilhlt/pdf-tei-editor/commit/b4e1fbccb3c2b2502624e1a9866c56a8e9170164))
* **xmleditor:** spinner in busy focus-mode buttons ([8ba3873](https://github.com/mpilhlt/pdf-tei-editor/commit/8ba3873f4d53f8e168f6e005f54b707c8611a6fb))

# [0.97.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.96.0...v0.97.0) (2026-12-04)

### Bug Fixes

* disable the PDF and XML toolbars and document menu entries without a loaded document ([#1056](https://github.com/mpilhlt/pdf-tei-editor/issues/1056)) ([29c929b](https://github.com/mpilhlt/pdf-tei-editor/commit/29c929be24c0705048024daab32f16bc8b3429e9))
* **doc-rules:** stop GitHub rate limits on permalink lookups ([7662f2e](https://github.com/mpilhlt/pdf-tei-editor/commit/7662f2e388b3e32aafd1e5eb3f3259389deb3bdc))
* **document-rules:** tolerate the xml handler running before start() ([bd730b4](https://github.com/mpilhlt/pdf-tei-editor/commit/bd730b40a0a31fd59fe4fd7bec4f318d91a0e652))
* **editor-sync:** stepping through a <pb/> navigation pages the PDF ([a944931](https://github.com/mpilhlt/pdf-tei-editor/commit/a9449314354a4fc7e426daf046fd796060dca44e)), closes [#1007](https://github.com/mpilhlt/pdf-tei-editor/issues/1007)
* keep the document status in the "Updated document rules" change ([9e90112](https://github.com/mpilhlt/pdf-tei-editor/commit/9e9011218439d15fb90c6bb5640cefe64363630a)), closes [#1029](https://github.com/mpilhlt/pdf-tei-editor/issues/1029)
* **progress:** show up to two lines of status text ([af0deab](https://github.com/mpilhlt/pdf-tei-editor/commit/af0deabf9ea7885156e69446125e26bab6bbc17d)), closes [#1014](https://github.com/mpilhlt/pdf-tei-editor/issues/1014)
* the PDF viewer is cleared when the source document is unloaded ([#1056](https://github.com/mpilhlt/pdf-tei-editor/issues/1056)) ([af189d7](https://github.com/mpilhlt/pdf-tei-editor/commit/af189d78ba8cef7292dc30b00e684141459dd5aa))
* **ui:** status dropdown keeps its menu open when an attribute is set to its value ([f79e227](https://github.com/mpilhlt/pdf-tei-editor/commit/f79e22728a4f94e6efd4fcc40499af3f70808ac7))
* **xml-editor:** align the PDF viewer and XML editor toolbar heights ([ddeb297](https://github.com/mpilhlt/pdf-tei-editor/commit/ddeb297ebfc69e58a6da76f2470e9c9b34e68414))
* **xmleditor:** hide gutters and content while no document is loaded ([c7d90e6](https://github.com/mpilhlt/pdf-tei-editor/commit/c7d90e6490f84abe4ac9135e6fffef3e8c8529cb))
* **xpath-navigation:** select a review unit whenever a document is loaded ([177b12c](https://github.com/mpilhlt/pdf-tei-editor/commit/177b12ca349171419b0df49a47a1c00cd9da233c))

### Features

* **editor-sync:** paging the PDF selects the page in a <pb/> navigation ([290a619](https://github.com/mpilhlt/pdf-tei-editor/commit/290a619222f7fa448dc20bb64bb1725893a9638f)), closes [#1007](https://github.com/mpilhlt/pdf-tei-editor/issues/1007) [#1064](https://github.com/mpilhlt/pdf-tei-editor/issues/1064)

# [0.96.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.95.0...v0.96.0) (2026-12-04)

### Bug Fixes

* **annotation:** replace grey tag colors, pin ref to purple ([b42b58d](https://github.com/mpilhlt/pdf-tei-editor/commit/b42b58ddb8ea085641bb0d9ec660de14bb241b69)), closes [#1019](https://github.com/mpilhlt/pdf-tei-editor/issues/1019)
* **deploy:** build once in update-instance.sh and quiet the server wait loop ([bd26b06](https://github.com/mpilhlt/pdf-tei-editor/commit/bd26b066fb89d5fa03986c8981c12ca632df3b78))
* **document-people:** reviewers add people to read-only documents ([d917f74](https://github.com/mpilhlt/pdf-tei-editor/commit/d917f74343a53d298de5ce40e25049c0654fedfb)), closes [#1055](https://github.com/mpilhlt/pdf-tei-editor/issues/1055)
* **help:** make the help icon legible on low-contrast displays ([ad92c13](https://github.com/mpilhlt/pdf-tei-editor/commit/ad92c1340ebe385521a518e3e7209849994e9bc7)), closes [#1019](https://github.com/mpilhlt/pdf-tei-editor/issues/1019)
* **xpath-navigation:** label the node navigation dropdown "Review unit" with a tooltip ([f53e02f](https://github.com/mpilhlt/pdf-tei-editor/commit/f53e02f91d65d3bc7b7ba8f0c5521d213da116df)), closes [#1008](https://github.com/mpilhlt/pdf-tei-editor/issues/1008)

### Features

* clear buttons in the source and target selectboxes unload the document ([#1056](https://github.com/mpilhlt/pdf-tei-editor/issues/1056)) ([ce6dde1](https://github.com/mpilhlt/pdf-tei-editor/commit/ce6dde1c7bf63866ca6a3088bdbacca267f23cfa))
* **diagnostics:** dismiss button on each diagnostic in the drawer ([#1059](https://github.com/mpilhlt/pdf-tei-editor/issues/1059)) ([38d7083](https://github.com/mpilhlt/pdf-tei-editor/commit/38d70835785f835237c1d6917492856ee6aba4ad)), closes [#1013](https://github.com/mpilhlt/pdf-tei-editor/issues/1013)
* **unit-review:** readable review entries in the diagnostics drawer ([f1c04df](https://github.com/mpilhlt/pdf-tei-editor/commit/f1c04df2a70a396209520f2ae0b7d54700606d88)), closes [#1057](https://github.com/mpilhlt/pdf-tei-editor/issues/1057)

# [0.95.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.94.0...v0.95.0) (2026-12-04)

### Features

* **unit-review:** diagnostics drawer follows the cursor line, speech bubble tab on not-OK units ([1db4d4c](https://github.com/mpilhlt/pdf-tei-editor/commit/1db4d4ce97e1da1d966bbad816dcb861ec6e56bb)), closes [#1048](https://github.com/mpilhlt/pdf-tei-editor/issues/1048)

# [0.94.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.93.0...v0.94.0) (2026-12-03)

### Bug Fixes

* **messages:** delete the message of a withdrawn not-OK review ([083c777](https://github.com/mpilhlt/pdf-tei-editor/commit/083c777f304a382bc907498e4b22fe3621c3c9e2))
* **messages:** ignore list responses of superseded requests ([20b8ba9](https://github.com/mpilhlt/pdf-tei-editor/commit/20b8ba9ee56d97091e0135743a3f28064d36cba1))
* **messages:** rename the Select all checkbox, which clashed with the diagnostics drawer's ([fcf7ff5](https://github.com/mpilhlt/pdf-tei-editor/commit/fcf7ff5b294059b2aa83aea450cc61cbd2e95d77))
* move the focus along when a review shortcut moves the cursor to the next unit ([71324fe](https://github.com/mpilhlt/pdf-tei-editor/commit/71324fe500065140def23b82df17bcbc19a4128c)), closes [#1042](https://github.com/mpilhlt/pdf-tei-editor/issues/1042)

### Features

* **diagnostics-drawer:** delete own reviews and comments with a trash button ([40ff9e4](https://github.com/mpilhlt/pdf-tei-editor/commit/40ff9e4735f39c12a8ab997f8fb80406b53e584e)), closes [#1041](https://github.com/mpilhlt/pdf-tei-editor/issues/1041)
* **messages:** select, bulk mark and delete messages, "Older than 1 month" filter ([38c5b1e](https://github.com/mpilhlt/pdf-tei-editor/commit/38c5b1e09beebc18e49e747514121dc349a05c15)), closes [#1011](https://github.com/mpilhlt/pdf-tei-editor/issues/1011)

# [0.93.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.92.2...v0.93.0) (2026-12-03)

### Bug Fixes

* **editor-sync:** show a statusbar message while Locate in PDF searches ([a80a7f9](https://github.com/mpilhlt/pdf-tei-editor/commit/a80a7f98a321a699fbc2b6c18d9d1c7fdc8c4640)), closes [#1015](https://github.com/mpilhlt/pdf-tei-editor/issues/1015)

### Features

* **diagnostics-drawer:** checking all differences unchecks the other diagnostics ([30e7fdf](https://github.com/mpilhlt/pdf-tei-editor/commit/30e7fdf44a55298a476e294bd420ade1e72d4480)), closes [#1016](https://github.com/mpilhlt/pdf-tei-editor/issues/1016)
* **diagnostics-drawer:** read-only listing, section select-all and export ([dd88c60](https://github.com/mpilhlt/pdf-tei-editor/commit/dd88c6030478c8d1ef565790ea06489cf2bf0a61)), closes [#1016](https://github.com/mpilhlt/pdf-tei-editor/issues/1016)
* **diagnostics:** show quoted text in diagnostic messages as boxed inline code ([cd76153](https://github.com/mpilhlt/pdf-tei-editor/commit/cd76153482e7e6d599052a77ffadd8413d1072cd)), closes [#1020](https://github.com/mpilhlt/pdf-tei-editor/issues/1020)
* **jobs:** resume OCR, extraction and backup jobs after a worker restart ([2fe4bf5](https://github.com/mpilhlt/pdf-tei-editor/commit/2fe4bf501236e0550679307fda7d4e923bc139af)), closes [#1018](https://github.com/mpilhlt/pdf-tei-editor/issues/1018)
* **ocr:** write inserted and deleted characters of text corrections ([5cb2d68](https://github.com/mpilhlt/pdf-tei-editor/commit/5cb2d68ea014d8e6f1fa3c3345e31f4c314e96d3)), closes [mpilhlt/pte-plugins#95](https://github.com/mpilhlt/pte-plugins/issues/95)
* take over the editing of a document from another session of the same user ([8de5725](https://github.com/mpilhlt/pdf-tei-editor/commit/8de5725e35d17f877d180f78da303915a53c1dc8)), closes [#1022](https://github.com/mpilhlt/pdf-tei-editor/issues/1022)

## [0.92.2](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.92.1...v0.92.2) (2026-11-30)

### Bug Fixes

* **ocr:** keep the OCR LLM review going when the model does not answer ([e5bebc0](https://github.com/mpilhlt/pdf-tei-editor/commit/e5bebc020a449e0fb4fb5dc6a6303acfe9428897))
* **ocr:** plain digits for footnote numbers in LLM OCR corrections ([7a2c907](https://github.com/mpilhlt/pdf-tei-editor/commit/7a2c9071aaf84fcef2c43aa336343032951f638f))

## [0.92.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.92.0...v0.92.1) (2026-11-30)

### Bug Fixes

* **jobs:** keep client jobs alive in hidden tabs and report failures in a dialog ([591b90e](https://github.com/mpilhlt/pdf-tei-editor/commit/591b90ed08583c7bb0a2c6787eb03120e6b68b88))
* **ocr:** cancel stops waiting for the LLM and for queued OCRmyPDF pages ([cba9ae6](https://github.com/mpilhlt/pdf-tei-editor/commit/cba9ae6bf7d8892aea9fe455a5264e7bd58c32bf))
* reload file data in other sessions only when a save changes the file list ([ea89b3e](https://github.com/mpilhlt/pdf-tei-editor/commit/ea89b3eea6f60dcb0730655be31179db035e9671)), closes [#994](https://github.com/mpilhlt/pdf-tei-editor/issues/994)
* speed up the file list by fixing the canonical PDF lookup ([97a5d6e](https://github.com/mpilhlt/pdf-tei-editor/commit/97a5d6ebb7eeda23d507e3cc44bc181ca103aeb5)), closes [#994](https://github.com/mpilhlt/pdf-tei-editor/issues/994)
* **state:** queue state changes dispatched during a running propagation cycle ([0e56f19](https://github.com/mpilhlt/pdf-tei-editor/commit/0e56f1937dd74f671898278c13f83ba01fc507b2))

# [0.92.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.91.0...v0.92.0) (2026-11-29)

### Bug Fixes

* download no tessdata_best models by default, let env apply over empty config ([eb4fa8a](https://github.com/mpilhlt/pdf-tei-editor/commit/eb4fa8a03ef4916c7f99d83d4bc219f9ecf5611e)), closes [#959](https://github.com/mpilhlt/pdf-tei-editor/issues/959)
* **editor-sync:** find page numbers and other short text on the <pb/> page ([c0c418d](https://github.com/mpilhlt/pdf-tei-editor/commit/c0c418d5f3e455bc7581caccb97db9d9989b94e5)), closes [#926](https://github.com/mpilhlt/pdf-tei-editor/issues/926)
* **editor-sync:** replace the "Sync with editor" switch with a "Locate in PDF" toggle button ([#987](https://github.com/mpilhlt/pdf-tei-editor/issues/987)) ([2329e04](https://github.com/mpilhlt/pdf-tei-editor/commit/2329e045006366ea6d61565f987295eb7695af41)), closes [#975](https://github.com/mpilhlt/pdf-tei-editor/issues/975)
* **files:** log a served file once per load; load PDFs in 1 MiB chunks ([#937](https://github.com/mpilhlt/pdf-tei-editor/issues/937)) ([24188f6](https://github.com/mpilhlt/pdf-tei-editor/commit/24188f6bfa2737736f9f7992884ea4ed311a7d8b))
* **frontend:** keep different findings on the same text when appending ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([9a31a40](https://github.com/mpilhlt/pdf-tei-editor/commit/9a31a40175ee977a0377c9a62293717be2ef658c))
* **jobs:** bump fastapi-jobqueue to v0.2.1 and run the DOI lookup in a thread ([#982](https://github.com/mpilhlt/pdf-tei-editor/issues/982)) ([55b93b2](https://github.com/mpilhlt/pdf-tei-editor/commit/55b93b25a5e08c1672f4a587dceb86ed3fa47c87))
* **jobs:** bump fastapi-jobqueue to v0.2.3 ([#986](https://github.com/mpilhlt/pdf-tei-editor/issues/986)) ([58c6d0d](https://github.com/mpilhlt/pdf-tei-editor/commit/58c6d0dbd9cc58fe002f4d2b9ee0b625a71e149a))
* **ocr:** address the final review of the LLM review of OCR errors ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([3f8ebc7](https://github.com/mpilhlt/pdf-tei-editor/commit/3f8ebc79b64acec6cf36a53b9a3dfe61ad730e60))
* **ocr:** clarify the OCR menu items with a clearer label and tooltips ([d2cb572](https://github.com/mpilhlt/pdf-tei-editor/commit/d2cb572b68e717a294d6589e2b11e2e509b348d0))
* **ocr:** clearer focus-mode button label, progress titles, disabled while running ([#948](https://github.com/mpilhlt/pdf-tei-editor/issues/948)) ([e84c292](https://github.com/mpilhlt/pdf-tei-editor/commit/e84c2928de8f5029fe62f52d7d1b1303b11f588a))
* **ocr:** create the version of the corrected PDF on the server ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([3f76a7b](https://github.com/mpilhlt/pdf-tei-editor/commit/3f76a7b0c7212319c3d802581679522c5d6b545e))
* **ocr:** ignore dash and quote forms in text corrections, respell words split differently ([#951](https://github.com/mpilhlt/pdf-tei-editor/issues/951)) ([c3d0bd0](https://github.com/mpilhlt/pdf-tei-editor/commit/c3d0bd09cdfc2a0cecf29c7a5a95ba5e767d6bad))
* **ocr:** one state model for reading and patching the text layer ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([826be6c](https://github.com/mpilhlt/pdf-tei-editor/commit/826be6c37cbc45ddc409c239067bd84fd5804e98))
* **ocr:** read OCR job files of older versions and skip unreadable ones ([#949](https://github.com/mpilhlt/pdf-tei-editor/issues/949)) ([dd7769f](https://github.com/mpilhlt/pdf-tei-editor/commit/dd7769f40521e5c0c23bafaa0672f22b5e365c42)), closes [#944](https://github.com/mpilhlt/pdf-tei-editor/issues/944)
* **ocr:** refuse text corrections if the PDF changed meanwhile; preview lists unwritable without corrections ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([7022b57](https://github.com/mpilhlt/pdf-tei-editor/commit/7022b572ea3485e331ad55f163780c4c8505ac29))
* **ocr:** report the uncounted OCRmyPDF work as its own phase ([#983](https://github.com/mpilhlt/pdf-tei-editor/issues/983)) ([300707e](https://github.com/mpilhlt/pdf-tei-editor/commit/300707e249a8a4f194fcc4347276799409957a0f))
* **ocr:** skip shifted tokens, report unrelated blocks and missing layer pages ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([ebd421d](https://github.com/mpilhlt/pdf-tei-editor/commit/ebd421df889440a0f70089d0c628738aafa23f17))
* **ocr:** stricter text layer checks for TJ, odd strings and fonts ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([67926b6](https://github.com/mpilhlt/pdf-tei-editor/commit/67926b614cb8248561c23057e856437325969f43))
* **plugins:** serve extensions that break the code conventions, with a warning ([#946](https://github.com/mpilhlt/pdf-tei-editor/issues/946)) ([67da09d](https://github.com/mpilhlt/pdf-tei-editor/commit/67da09d4eef6b94a97a0818c9d808b939bcf8118))
* **security:** parse user XML without entities, bind XPath values; raise test job timeout ([#989](https://github.com/mpilhlt/pdf-tei-editor/issues/989)) ([7d81ee6](https://github.com/mpilhlt/pdf-tei-editor/commit/7d81ee6baeb5e67439fd2a452ef487f5ef2756ef)), closes [#988](https://github.com/mpilhlt/pdf-tei-editor/issues/988) [#988](https://github.com/mpilhlt/pdf-tei-editor/issues/988)
* **tei-wizard:** accept all applies pretty-printing, pb on its own line ([e89b4e1](https://github.com/mpilhlt/pdf-tei-editor/commit/e89b4e1dde3cb4334da5109e71d69fa7dcbed31d)), closes [#927](https://github.com/mpilhlt/pdf-tei-editor/issues/927)
* **tests:** move OCR text layer fixture out of the ocrmypdf plugin ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([cddeb2f](https://github.com/mpilhlt/pdf-tei-editor/commit/cddeb2f80891e5060bdf99fc03c0e837feb059ac))
* **xml-annotation:** visual mode whitespace keys never delete or overwrite text ([1649b0f](https://github.com/mpilhlt/pdf-tei-editor/commit/1649b0f8de608db3ca5af755bded176a27f5ecc5))
* **xmleditor:** hide selection matches while the search panel is open ([c5a06d2](https://github.com/mpilhlt/pdf-tei-editor/commit/c5a06d2bca67348e66a0f0a492dd179fe7494186)), closes [#962](https://github.com/mpilhlt/pdf-tei-editor/issues/962)

### Features

* **extraction:** label extractions after text recognition ([9c73d63](https://github.com/mpilhlt/pdf-tei-editor/commit/9c73d63c82322ae1ab4c7f66e52a57d2f7948636))
* **frontend:** shared LLM findings display ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([c80277a](https://github.com/mpilhlt/pdf-tei-editor/commit/c80277a8644c42961193f87ee4bc66c5034f3cce))
* keep the original PDF after OCR for versions made from it (backend) ([07a4bfd](https://github.com/mpilhlt/pdf-tei-editor/commit/07a4bfd553acedcaa6ea16f103424a20189087bc)), closes [#924](https://github.com/mpilhlt/pdf-tei-editor/issues/924)
* **llm:** shared JSON parsing, retry and error mapping for LLM reviews ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([03e8cb0](https://github.com/mpilhlt/pdf-tei-editor/commit/03e8cb0ddf58155a7ba6921c268ec837d2017256))
* **ocr:** add "Correct OCR errors in PDF (LLM)" to run the correction on its own ([b9be459](https://github.com/mpilhlt/pdf-tei-editor/commit/b9be4599a46e150321789764208c8c89f0724209))
* **ocr:** cancel writing text corrections to the PDF ([d65ca5c](https://github.com/mpilhlt/pdf-tei-editor/commit/d65ca5cd62948634ff19b0c5131b4a9a58e75989))
* **ocr:** cancellable progress widget for text recognition; standalone OCR correction ([#938](https://github.com/mpilhlt/pdf-tei-editor/issues/938)) ([729f6fb](https://github.com/mpilhlt/pdf-tei-editor/commit/729f6fb7173bf629478385da011e59fc6c19624e))
* **ocr:** derive text layer corrections from the TEI ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([863f191](https://github.com/mpilhlt/pdf-tei-editor/commit/863f191474296c3af3a21bd8b296af3440c182d4))
* **ocr:** export Tesseract training lines from reviewed pages ([a813152](https://github.com/mpilhlt/pdf-tei-editor/commit/a813152cf753c5df80c88d929bea32fca66e86c4)), closes [#959](https://github.com/mpilhlt/pdf-tei-editor/issues/959) [#959](https://github.com/mpilhlt/pdf-tei-editor/issues/959)
* **ocr:** export Tesseract training lines from reviewed pages ([#969](https://github.com/mpilhlt/pdf-tei-editor/issues/969)) ([ab354f0](https://github.com/mpilhlt/pdf-tei-editor/commit/ab354f057f60e3f0a18c9780de3aa31baf2c8e85)), closes [#959](https://github.com/mpilhlt/pdf-tei-editor/issues/959) [#959](https://github.com/mpilhlt/pdf-tei-editor/issues/959)
* **ocr:** install tessdata_best models and add fast/best model option ([981d25f](https://github.com/mpilhlt/pdf-tei-editor/commit/981d25f954d696bd70e2d32f847bc879255e464d)), closes [#959](https://github.com/mpilhlt/pdf-tei-editor/issues/959) [#959](https://github.com/mpilhlt/pdf-tei-editor/issues/959)
* **ocr:** LLM review of OCR errors ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([491806b](https://github.com/mpilhlt/pdf-tei-editor/commit/491806b69382a623feb444ca87993058bc611929))
* **ocr:** make footnote marker repair and image optimization optional ([44a8433](https://github.com/mpilhlt/pdf-tei-editor/commit/44a8433421d015cab2130f76b0f3e249e22715cc))
* **ocr:** patch words of the OCR text layer, keeping their width ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([ad2e6ae](https://github.com/mpilhlt/pdf-tei-editor/commit/ad2e6aebb5f7bd5aabb2ab1c5fab1e57a3380339))
* **ocr:** read the words of the OCR text layer ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([783a884](https://github.com/mpilhlt/pdf-tei-editor/commit/783a884e433b2db9e83d8d46d343d0488644e269))
* **ocr:** record OCR corrections in the revision history ([5959c50](https://github.com/mpilhlt/pdf-tei-editor/commit/5959c50d06e6ab2ef4042d2b59c1d36dd5741f68))
* **ocr:** record OCR corrections in the revision history ([#952](https://github.com/mpilhlt/pdf-tei-editor/issues/952)) ([c529ab1](https://github.com/mpilhlt/pdf-tei-editor/commit/c529ab117a18b703225f48fd9e48182457963462))
* **ocr:** routes for the LLM review of OCR errors ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([f27d5dd](https://github.com/mpilhlt/pdf-tei-editor/commit/f27d5ddf567db5887c08fa61ba087d451caced84))
* **ocr:** routes to write TEI text corrections to the PDF ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([9f29983](https://github.com/mpilhlt/pdf-tei-editor/commit/9f299832fd603e2b81c65167cdcf772221ec338b))
* **ocr:** run text recognition with a cancellable progress widget ([737946d](https://github.com/mpilhlt/pdf-tei-editor/commit/737946d7de807d9bce9aa4eb273cd61417762a0b))
* **ocr:** show the progress of writing text corrections to the PDF ([#942](https://github.com/mpilhlt/pdf-tei-editor/issues/942)) ([bf2da78](https://github.com/mpilhlt/pdf-tei-editor/commit/bf2da782a698ae2a6170411d8e0cc764f7f25cc5))
* **ocr:** Tools action to find OCR errors with an LLM ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([7b8d390](https://github.com/mpilhlt/pdf-tei-editor/commit/7b8d390f7c1861a96c982269b19748c274061067))
* **ocr:** Tools action to write text corrections to the PDF ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([a0cda4d](https://github.com/mpilhlt/pdf-tei-editor/commit/a0cda4d3a2ff9a3ac61ac5f4f4537d649b0aa491))
* **ocr:** write the OCR corrections of a unit into the PDF without a new version ([b643514](https://github.com/mpilhlt/pdf-tei-editor/commit/b643514fce1f48edae3267a61d4fae527aad728e)), closes [#954](https://github.com/mpilhlt/pdf-tei-editor/issues/954)
* **pdfviewer:** PDF information dialog with OCR and text correction records ([b5f82ac](https://github.com/mpilhlt/pdf-tei-editor/commit/b5f82acd5632aa1b19590a1e733d1d6af36380c6))
* **pdfviewer:** show the original PDF notice as a clock icon with a tooltip ([bcd7f6c](https://github.com/mpilhlt/pdf-tei-editor/commit/bcd7f6ca99c964801993054ac8eae1ad209ead78))
* **plugin-api:** corrected PDF handlers ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([f8338c3](https://github.com/mpilhlt/pdf-tei-editor/commit/f8338c3dea3ba2bd82bcdc1cf65577476339ffbe))
* **progress:** card with Run in background/Cancel, progress rings when minimized, draggable ([#984](https://github.com/mpilhlt/pdf-tei-editor/issues/984)) ([0788613](https://github.com/mpilhlt/pdf-tei-editor/commit/07886134bdd87cbd0c57c517e84f0cbde31bad32)), closes [#977](https://github.com/mpilhlt/pdf-tei-editor/issues/977)
* **progress:** flex-container stacking and optional widget title ([c19c7b7](https://github.com/mpilhlt/pdf-tei-editor/commit/c19c7b768151bb181987e445e33ec0b88921a6e3)), closes [#939](https://github.com/mpilhlt/pdf-tei-editor/issues/939)
* separate drawer section for sync diagnostics and a prompt for differences at load ([#979](https://github.com/mpilhlt/pdf-tei-editor/issues/979)) ([3ceaa31](https://github.com/mpilhlt/pdf-tei-editor/commit/3ceaa3109e86dd0c78ee77972093c37d511f106f))
* shared data directory; download tessdata_best models at startup ([342972c](https://github.com/mpilhlt/pdf-tei-editor/commit/342972c840959ae0ee1e7d6d0717fad5a79006e4)), closes [#964](https://github.com/mpilhlt/pdf-tei-editor/issues/964) [#959](https://github.com/mpilhlt/pdf-tei-editor/issues/959)
* show versions made before OCR with their original PDF ([2714f73](https://github.com/mpilhlt/pdf-tei-editor/commit/2714f73f00f4eab0f1a3544b89849858ce2df3eb)), closes [#924](https://github.com/mpilhlt/pdf-tei-editor/issues/924)
* **tei:** page window helpers in zone_lines ([#931](https://github.com/mpilhlt/pdf-tei-editor/issues/931)) ([9fe0418](https://github.com/mpilhlt/pdf-tei-editor/commit/9fe0418f394cac1fecaf28242ca4624d4bc2fdbb))
* **text-corrections:** close the dialog before the corrections are written ([#985](https://github.com/mpilhlt/pdf-tei-editor/issues/985)) ([606e11e](https://github.com/mpilhlt/pdf-tei-editor/commit/606e11eddcb697cdc307b512e68a2b1c21e3cf73))
* undo-friendly sync diagnostics and a prompt to synchronize text changes with the PDF ([fd5419d](https://github.com/mpilhlt/pdf-tei-editor/commit/fd5419d5c5764591c943bae53e49420464062595)), closes [#968](https://github.com/mpilhlt/pdf-tei-editor/issues/968)
* **xml-annotation:** Enter, Tab and Shift-Tab reformat whitespace in visual mode ([934fb01](https://github.com/mpilhlt/pdf-tei-editor/commit/934fb010f069100214a40d65e4b0b66867665752))

# [0.91.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.90.1...v0.91.0) (2026-11-25)

### Bug Fixes

* **deploy:** raise nginx client_max_body_size to 200M ([4d51132](https://github.com/mpilhlt/pdf-tei-editor/commit/4d51132727503c1a714af92df25a5d67becf9fe5))
* **file-selection:** keep the current collection when opening a document in several collections ([db65bed](https://github.com/mpilhlt/pdf-tei-editor/commit/db65bed94987403888758b391e538f55cd70cdc4)), closes [#152](https://github.com/mpilhlt/pdf-tei-editor/issues/152)
* **pdfviewer:** remove highlight when "Sync with editor" is turned off ([9d277fa](https://github.com/mpilhlt/pdf-tei-editor/commit/9d277fa7328974a971c36d9a94d92d18f24a5282)), closes [#903](https://github.com/mpilhlt/pdf-tei-editor/issues/903)

### Features

* **extraction:** ask before declaring a registry language the text contradicts ([77f6b4c](https://github.com/mpilhlt/pdf-tei-editor/commit/77f6b4cc8d29b88453ca52bdf4ce8f8ef645a2e7))
* **extraction:** check that the extractor is ready before text recognition ([6245856](https://github.com/mpilhlt/pdf-tei-editor/commit/6245856a4db6a33c1bbbe2dadd18f5c934c6c3e8))
* **extraction:** show OCR options placeholder until the engines are loaded ([7590059](https://github.com/mpilhlt/pdf-tei-editor/commit/75900594dea6bb5a605bc8c9c2da18a2fee06c50))
* **ocr:** repair misrecognized superscript footnote markers ([dc41b60](https://github.com/mpilhlt/pdf-tei-editor/commit/dc41b603dcda606714dc01b846a27c159993cadd)), closes [#904](https://github.com/mpilhlt/pdf-tei-editor/issues/904)
* **ocr:** repair superscript footnote markers without parenthesis ([2b86b6f](https://github.com/mpilhlt/pdf-tei-editor/commit/2b86b6ff1ffcfe272cfefb1a2531e87b0f8c8069)), closes [#904](https://github.com/mpilhlt/pdf-tei-editor/issues/904)
* **ocr:** report OCR progress, speed up marker repair, move run details to own log ([afeca49](https://github.com/mpilhlt/pdf-tei-editor/commit/afeca49b6bf4f49b0e4b0f4e770775d90c39a53d)), closes [#904](https://github.com/mpilhlt/pdf-tei-editor/issues/904)
* **ocr:** report progress while repairing footnote numbers ([6858cae](https://github.com/mpilhlt/pdf-tei-editor/commit/6858caefaa17297f329a8b9f9a823c7e0d113a9a))

## [0.90.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.90.0...v0.90.1) (2026-11-22)


### Bug Fixes

* **editor-sync:** do not jump to page 1 when the cursor is in whitespace between elements ([a92880a](https://github.com/mpilhlt/pdf-tei-editor/commit/a92880aecd283d65dcf7995749e62ce0c9f16dae)), closes [#900](https://github.com/mpilhlt/pdf-tei-editor/issues/900)
* **unit-review:** anchor the review meter tooltip, make unreviewed units reachable ([02926ae](https://github.com/mpilhlt/pdf-tei-editor/commit/02926ae02c9b4556e084bf79ed0214b4bc9d71a5)), closes [#902](https://github.com/mpilhlt/pdf-tei-editor/issues/902)
* **unit-review:** show the click hint in the review meter tooltip from the start ([8d3abc8](https://github.com/mpilhlt/pdf-tei-editor/commit/8d3abc814fe573942154e257970ee70ae87dadcb)), closes [#902](https://github.com/mpilhlt/pdf-tei-editor/issues/902)
* **xmleditor:** keep a loaded document when other state changes arrive during the load ([460bee3](https://github.com/mpilhlt/pdf-tei-editor/commit/460bee35d676bf99aca11d62bf3b1257c89ae161)), closes [#893](https://github.com/mpilhlt/pdf-tei-editor/issues/893)

# [0.90.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.89.1...v0.90.0) (2026-11-22)


### Bug Fixes

* **file-selection:** show the loaded document when the collection filter excludes it ([5796137](https://github.com/mpilhlt/pdf-tei-editor/commit/5796137c87e5cecc7f8a7f3861d27c59c51134f5))
* **merge-view:** keep the side-by-side diff window in sync while it is in the background ([b52f8ce](https://github.com/mpilhlt/pdf-tei-editor/commit/b52f8ce0297241f2577d64e0af8957b7d61f8226))
* **merge-view:** let the active side lead the side-by-side scroll sync ([d764c11](https://github.com/mpilhlt/pdf-tei-editor/commit/d764c11c66a08b6f0ecdb0a9580fe15c041aabe8))
* **merge-view:** rename the side-by-side window's checkbox to "Scroll with editor" ([96d9d15](https://github.com/mpilhlt/pdf-tei-editor/commit/96d9d157f10a1e9b06537afd0ed2d0c8356f6764))
* **xmleditor:** correct scrollLineToTop() when CodeMirror scrolls by estimated line heights ([f4bc516](https://github.com/mpilhlt/pdf-tei-editor/commit/f4bc516d4d5ce8fc098e7d76d51a1323a4a5a0fd))


### Features

* **editor-sync:** two-way sync of XML editor and PDF viewer, faster lookup of large units ([a3954aa](https://github.com/mpilhlt/pdf-tei-editor/commit/a3954aa4d8dadc757e53662dacb8c6616961c1e9)), closes [#892](https://github.com/mpilhlt/pdf-tei-editor/issues/892)
* **merge-view:** add a read-only side-by-side diff window ([8b75c7e](https://github.com/mpilhlt/pdf-tei-editor/commit/8b75c7e93b741c4db3f8a06dfc9802e331d57f2d))
* **merge-view:** sync the side-by-side diff window with the editor, add Close button ([6e69671](https://github.com/mpilhlt/pdf-tei-editor/commit/6e69671b2b826388c907021fe408f9aa0b5b85c8))

## [0.89.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.89.0...v0.89.1) (2026-11-22)


### Bug Fixes

* **deploy:** start without npm on the PATH and add systemd setup for git checkouts ([e197b48](https://github.com/mpilhlt/pdf-tei-editor/commit/e197b487cc968fb1fd12519bb664e573282036f6))
* **ocr:** queue OCR runs server-wide and reject duplicate jobs per PDF ([b5a8f02](https://github.com/mpilhlt/pdf-tei-editor/commit/b5a8f02c3c79e489c789ec900c473da9172a4b2e)), closes [#887](https://github.com/mpilhlt/pdf-tei-editor/issues/887)
* **ocr:** run OCR as a background job and demote library log noise ([8b3620d](https://github.com/mpilhlt/pdf-tei-editor/commit/8b3620db0063271b9c57bc108b6ba71f0ea36799)), closes [#886](https://github.com/mpilhlt/pdf-tei-editor/issues/886) [#887](https://github.com/mpilhlt/pdf-tei-editor/issues/887)
* **ocr:** validate OCR job ids before building the job file path ([ca99675](https://github.com/mpilhlt/pdf-tei-editor/commit/ca99675e7db67c74bf845e66516636c064d69ceb)), closes [#92](https://github.com/mpilhlt/pdf-tei-editor/issues/92)

# [0.89.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.88.1...v0.89.0) (2026-11-20)


### Bug Fixes

* **document-rules:** allow overrides and machine rule sync in read-only documents ([6d8dd53](https://github.com/mpilhlt/pdf-tei-editor/commit/6d8dd539df58747c4972ef9120be9b3ddffcc98e))
* **document-rules:** explain in read-only documents how to act on outdated machine rules ([30e53ac](https://github.com/mpilhlt/pdf-tei-editor/commit/30e53ac97a3d547b6fe2bab87acea4a328986dc7))
* **markdown:** remove GitHub alert markers from rendered admonitions ([a9aef86](https://github.com/mpilhlt/pdf-tei-editor/commit/a9aef869b223deb6e221cad2a4aec8f9c6401e1a))
* **navigation:** place the cursor at a milestone instead of selecting its range ([2a74044](https://github.com/mpilhlt/pdf-tei-editor/commit/2a74044498a79198c010015776ad028685bae1cb))
* **plugins:** upgrade all plugins before restarting the server once ([940f8df](https://github.com/mpilhlt/pdf-tei-editor/commit/940f8df262086a787d12207184fe133c5c064c34)), closes [#847](https://github.com/mpilhlt/pdf-tei-editor/issues/847)
* release document locks when a session ends ([d9079df](https://github.com/mpilhlt/pdf-tei-editor/commit/d9079df9afc98df6e034d61f41bd656be8a95529)), closes [#851](https://github.com/mpilhlt/pdf-tei-editor/issues/851)
* **unit-review:** undo restores the marks of units an edit merged or removed ([0952613](https://github.com/mpilhlt/pdf-tei-editor/commit/0952613f07e3bfc0803cdfb0442aa069ea327113))
* **xml-annotation:** clicking a badge keeps the selected element ([dbe404f](https://github.com/mpilhlt/pdf-tei-editor/commit/dbe404fc2cc0fab4b5b8bd036b2baac483991fce)), closes [#834](https://github.com/mpilhlt/pdf-tei-editor/issues/834)
* **xmleditor:** accept all merge view changes in one transaction ([6e4ed33](https://github.com/mpilhlt/pdf-tei-editor/commit/6e4ed33778c56e968f25a0b82a2a1afefa72990c))
* **xpath-navigation:** arrow keys go to the previous/next node in the visual mode ([0c74711](https://github.com/mpilhlt/pdf-tei-editor/commit/0c747112b33ad057f60989bea2fa5a33351b647b)), closes [#835](https://github.com/mpilhlt/pdf-tei-editor/issues/835)
* **xpath-navigation:** arrow keys move the focus to the previous/next node in focus mode ([c43adcd](https://github.com/mpilhlt/pdf-tei-editor/commit/c43adcdeb8a05ee2dbf29fd3ccaaea94b1e149f4)), closes [#835](https://github.com/mpilhlt/pdf-tei-editor/issues/835)
* **xpath-navigation:** resolve navigation xpaths across parents ([81f8804](https://github.com/mpilhlt/pdf-tei-editor/commit/81f88040ca586d3c1e95fa5837d790f555a842b6))


### Features

* **annotation-guide:** full-text search and standalone guide window ([8b5cdc2](https://github.com/mpilhlt/pdf-tei-editor/commit/8b5cdc28a5277ecb59e0e6ae7fdbfe5091554fa8)), closes [#879](https://github.com/mpilhlt/pdf-tei-editor/issues/879)
* let installed plugins contribute pages to the user manual ([fcf13ce](https://github.com/mpilhlt/pdf-tei-editor/commit/fcf13ce5a9b82d8b95f60c3fbedcf2a37905fdf2)), closes [#871](https://github.com/mpilhlt/pdf-tei-editor/issues/871)
* **manual:** inference slot and heading anchors for plugin manual pages ([0de8e31](https://github.com/mpilhlt/pdf-tei-editor/commit/0de8e317b65cf6e4f57ff4e6401d0875cb517463)), closes [mpilhlt/pte-plugins#66](https://github.com/mpilhlt/pte-plugins/issues/66)
* **manual:** standalone manual window with shareable links and full-text search ([3623c57](https://github.com/mpilhlt/pdf-tei-editor/commit/3623c577c1e85dafbd32d38f8143f6b2c6818103)), closes [#875](https://github.com/mpilhlt/pdf-tei-editor/issues/875)
* **navigation:** navigate milestones such as <pb/> by the text up to the next one ([a286008](https://github.com/mpilhlt/pdf-tei-editor/commit/a286008ef3d92c0b14f5bd536c6e3902698f8509)), closes [#865](https://github.com/mpilhlt/pdf-tei-editor/issues/865)
* **ocr:** add text recognition step before extraction ([d79f04d](https://github.com/mpilhlt/pdf-tei-editor/commit/d79f04d05ab38c460d02d8b391f9a4686a808d52)), closes [#821](https://github.com/mpilhlt/pdf-tei-editor/issues/821)
* **ocr:** detect misplaced text layers and replace them without rasterizing ([6e4f245](https://github.com/mpilhlt/pdf-tei-editor/commit/6e4f245ef63e814251883e3f0c571813001e59c0)), closes [#838](https://github.com/mpilhlt/pdf-tei-editor/issues/838)
* **pdfviewer:** clear the no-match message when a later search succeeds ([5a61a4c](https://github.com/mpilhlt/pdf-tei-editor/commit/5a61a4cd1bdda3d6da00841350b55715b1405855))
* **pdfviewer:** show the Autosearch no-match message in the statusbar ([47512a0](https://github.com/mpilhlt/pdf-tei-editor/commit/47512a07e11ae706464022f93aaa68e7b6852c47))
* **plugins:** alert admins of plugin updates and add "Upgrade installed" ([1df6933](https://github.com/mpilhlt/pdf-tei-editor/commit/1df6933ae465c1e9e8cd7f81c2c3f59c16a684fa)), closes [#825](https://github.com/mpilhlt/pdf-tei-editor/issues/825)
* read and insert <pb/> page breaks in zone documents ([e890810](https://github.com/mpilhlt/pdf-tei-editor/commit/e890810f661373dec1829fb5c3f7c6cd4621cf74)), closes [#860](https://github.com/mpilhlt/pdf-tei-editor/issues/860)
* **tei-wizard:** keep Convert XML comments, ask for confirmation before it runs ([f8ace36](https://github.com/mpilhlt/pdf-tei-editor/commit/f8ace36ddb8055b83328fa650d844d89ba43f680)), closes [#819](https://github.com/mpilhlt/pdf-tei-editor/issues/819)
* **tei-wizard:** menu of the enhancements that apply to the document, Pretty Print by review units ([08a09d7](https://github.com/mpilhlt/pdf-tei-editor/commit/08a09d708f9d8c614acba99ff283595deb2ed42b)), closes [#819](https://github.com/mpilhlt/pdf-tei-editor/issues/819)
* **unit-review:** load the page layout once the document's variant is known ([5d68a8f](https://github.com/mpilhlt/pdf-tei-editor/commit/5d68a8f478a5c9d14be30b8d682e97d3762c458b))
* **unit-review:** review zone documents by page from a line layout ([7b7a00e](https://github.com/mpilhlt/pdf-tei-editor/commit/7b7a00e90687677b18c41612736f4ef6efac6e74)), closes [#808](https://github.com/mpilhlt/pdf-tei-editor/issues/808)
* **xpath-navigation:** keep the position when switching the XPath ([6c1b911](https://github.com/mpilhlt/pdf-tei-editor/commit/6c1b911461792a8ac3b869b55cca3e4c1c460bd2))
* **xpath-navigation:** store the current node as (path)[n] and keep the position on switch ([0f95742](https://github.com/mpilhlt/pdf-tei-editor/commit/0f95742d3d7e3740329d96fec3fb7f06faecb201))
* **zone-lines:** insert <pb/> before the zone when the page starts with it ([32284ce](https://github.com/mpilhlt/pdf-tei-editor/commit/32284ce8ef0d704899d4f8fb60684486ce234198))
* **zone-lines:** page windows of a zone document ([9cc0b7d](https://github.com/mpilhlt/pdf-tei-editor/commit/9cc0b7d624ea716a5d02213150dbf8489ddd6722))

## [0.88.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.88.0...v0.88.1) (2026-11-18)


### Bug Fixes

* **bookmarks:** show the gutter markers when a document is opened ([2f18072](https://github.com/mpilhlt/pdf-tei-editor/commit/2f18072223463e134fa18c1cc2208e5ffb7d92c9)), closes [#823](https://github.com/mpilhlt/pdf-tei-editor/issues/823)
* **dashboard:** do not show the dashboard when opened with a document link ([e21f8ce](https://github.com/mpilhlt/pdf-tei-editor/commit/e21f8ce9cd64d8afe95b5066e1acb5931638fcac)), closes [#820](https://github.com/mpilhlt/pdf-tei-editor/issues/820)
* **xml-annotation:** rebuild decorations when the parser extends the tree ([943dfe4](https://github.com/mpilhlt/pdf-tei-editor/commit/943dfe4bef905b689e2e836fccd9658fbd8b7508)), closes [#826](https://github.com/mpilhlt/pdf-tei-editor/issues/826)
* **xml-annotation:** undo and redo in the visual annotation mode ([2fb8183](https://github.com/mpilhlt/pdf-tei-editor/commit/2fb81831c251c7c944fca66dae51b4f682b0c67f)), closes [#824](https://github.com/mpilhlt/pdf-tei-editor/issues/824)

# [0.88.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.87.0...v0.88.0) (2026-11-18)


### Bug Fixes

* **collections:** sort collections by name and reload menus via rename/relabel extension points ([a878406](https://github.com/mpilhlt/pdf-tei-editor/commit/a8784063ecbf01007919881df51ae9ae506548c8))
* **files:** log the document.save event at debug level ([c186344](https://github.com/mpilhlt/pdf-tei-editor/commit/c18634456fc7bf8372c3b174e2ae7be9bcfa5b1d)), closes [#366](https://github.com/mpilhlt/pdf-tei-editor/issues/366)
* **plugins:** show the server's message when a plugin download fails ([8926e13](https://github.com/mpilhlt/pdf-tei-editor/commit/8926e130e08b6afae4fa6b59bf553512eb58c0ac)), closes [pte-plugins#54](https://github.com/pte-plugins/issues/54) [#504](https://github.com/mpilhlt/pdf-tei-editor/issues/504)
* **unit-review:** show disputed units in amber instead of dotted red/green ([03d8145](https://github.com/mpilhlt/pdf-tei-editor/commit/03d8145668f16d42c9ee36006c0cbac7773bf8ae)), closes [#794](https://github.com/mpilhlt/pdf-tei-editor/issues/794)
* **xpath-navigation:** keep the dropdown expression when the cursor moves ([756c3ba](https://github.com/mpilhlt/pdf-tei-editor/commit/756c3bac09e3585bb3878b6e065f4127e940ce9a))
* **xpath-navigation:** restore default export lost in merge ([5d99a5f](https://github.com/mpilhlt/pdf-tei-editor/commit/5d99a5f882f6009477a7f6cd3bd541a1a2835d86))


### Features

* **access-control:** make owner-based mode the default ([ef6ac2e](https://github.com/mpilhlt/pdf-tei-editor/commit/ef6ac2e01acd605b13564f297d1cf694e10e7f72)), closes [#796](https://github.com/mpilhlt/pdf-tei-editor/issues/796)
* **cli:** log command line clients in with an access token only ([29e9088](https://github.com/mpilhlt/pdf-tei-editor/commit/29e90880a9ea3edcf69877031f120a1d5f6a35ff))
* **rbac:** rename the ids of users, projects and collections ([052484f](https://github.com/mpilhlt/pdf-tei-editor/commit/052484ff29f10b704210d681c316ee42ddf747a6)), closes [#801](https://github.com/mpilhlt/pdf-tei-editor/issues/801)
* **xml-annotation:** display-only chips in visual mode ([6dc14dc](https://github.com/mpilhlt/pdf-tei-editor/commit/6dc14dc19dd1b4338af2b6e9cb0d239c2d3c01fe)), closes [#813](https://github.com/mpilhlt/pdf-tei-editor/issues/813)
* **xmleditor:** move markup commands up in the context menu, mark Shift variants, hide History ([3a32645](https://github.com/mpilhlt/pdf-tei-editor/commit/3a326451c1dcf54c281bcc7e26d90b099adb6b27))
* **xmleditor:** split elements in the visual mode and in a new line with Shift ([5582a4b](https://github.com/mpilhlt/pdf-tei-editor/commit/5582a4b04448cc3fff56bcf04a1b8284859d1a14))
* **xmleditor:** split the element at the cursor from the context menu ([734e572](https://github.com/mpilhlt/pdf-tei-editor/commit/734e572b94f8cd2931da9a4171aafc0357d4ec6a)), closes [#802](https://github.com/mpilhlt/pdf-tei-editor/issues/802)
* **xpath-navigation:** own plugin with editable navigation XPaths ([509c2da](https://github.com/mpilhlt/pdf-tei-editor/commit/509c2dafec1b9450a1368039599a86c556e2d84c)), closes [#803](https://github.com/mpilhlt/pdf-tei-editor/issues/803)

# [0.87.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.86.1...v0.87.0) (2026-11-16)


### Bug Fixes

* **pdfviewer:** pass PDF.js asset URLs so scanned pages render ([ad19cfe](https://github.com/mpilhlt/pdf-tei-editor/commit/ad19cfea98a94567a6fe4c30e3e1f587c4318f1f))


### Features

* mark the gold version with the award icon instead of an emoji ([bb5c704](https://github.com/mpilhlt/pdf-tei-editor/commit/bb5c704da88d83fa99174e8e486a7fe97603869d))
* show the gold version with a medal in the version trees of the Target XML menu ([77d7c61](https://github.com/mpilhlt/pdf-tei-editor/commit/77d7c61842e065b3ee1eb208c75b2949c5a6bc3e))

## [0.86.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.86.0...v0.86.1) (2026-11-16)


### Bug Fixes

* **document-actions:** annotators saving a copy of the gold version do not try to set gold ([eb83ea0](https://github.com/mpilhlt/pdf-tei-editor/commit/eb83ea090d543dbec3d7b0660f5aae7cec6cf43f))
* **document-actions:** typo in the help text of the Save Revision dialog ([b8deb70](https://github.com/mpilhlt/pdf-tei-editor/commit/b8deb70423cf1ed6dfc56c2ac41728b5a026cf48))
* **info:** also remove the "--!>" comment end marker ([c54f15c](https://github.com/mpilhlt/pdf-tei-editor/commit/c54f15cadf12555ca34e1fd044e693193e4f860f))
* **info:** escape the manual page path in resolved image paths ([8b33d77](https://github.com/mpilhlt/pdf-tei-editor/commit/8b33d7792eece66b2b237feb28b882074f483e63))
* **info:** keep HTML comments of the manual hidden ([d7c0f2b](https://github.com/mpilhlt/pdf-tei-editor/commit/d7c0f2ba1a48bc8d63048960a97ee47298855338))
* **info:** remove comment markers from the manual HTML until none is left ([2d2fab4](https://github.com/mpilhlt/pdf-tei-editor/commit/2d2fab4f73d13b3b2e88317df16dc196467df2b1))
* **info:** resolve manual image paths without the document's base URL ([ece0f51](https://github.com/mpilhlt/pdf-tei-editor/commit/ece0f51a4af4fbe336e91c8414da63c32e7d7e3e))
* **info:** show the images of the user manual in the app ([fe06f11](https://github.com/mpilhlt/pdf-tei-editor/commit/fe06f11a3cd76a3520ac3d2346617a29be0f63de))
* **unit-review:** show the element text in popover headers unescaped ([9d0554e](https://github.com/mpilhlt/pdf-tei-editor/commit/9d0554e4985b07fdbe480a57f06cad05d7e4c850))

# [0.86.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.85.0...v0.86.0) (2026-11-14)


### Bug Fixes

* **editor:** center comment and bookmark markers in the shared gutter column ([6070ceb](https://github.com/mpilhlt/pdf-tei-editor/commit/6070ceba182bb1f0d2f95c8c35b5ce96e33e1b3e))
* **plugins:** authenticate plugin routes through the session header only ([28ac14f](https://github.com/mpilhlt/pdf-tei-editor/commit/28ac14f1b66e5039c27b250e948bd197639110b7)), closes [#734](https://github.com/mpilhlt/pdf-tei-editor/issues/734)
* **review-queue:** do not list frozen versions as waiting for review ([a49a67e](https://github.com/mpilhlt/pdf-tei-editor/commit/a49a67e119043088afd3e28a37ffdab3c1389a35))
* **review-queue:** do not list the user's own versions ([6bb1659](https://github.com/mpilhlt/pdf-tei-editor/commit/6bb16597b93b8e6ddc44273d320e56aeb410b6f4))


### Features

* **bookmarks:** bookmark markers in the editor gutter ([e64d408](https://github.com/mpilhlt/pdf-tei-editor/commit/e64d4083b6cc361727b1fbdfd7ee9f7854df746b))
* **bookmarks:** delete bookmarks with their file ([8124516](https://github.com/mpilhlt/pdf-tei-editor/commit/81245163a502742b3cca968c77a38292e90b1760))
* **bookmarks:** private bookmarks on elements of the text ([e9e575d](https://github.com/mpilhlt/pdf-tei-editor/commit/e9e575d8c669c3e168a73327c7b4745086381d79))
* **editor:** shared gutter column for comment and bookmark markers ([d21571b](https://github.com/mpilhlt/pdf-tei-editor/commit/d21571ba4c98bc0308415f0c17083d075d0a6d7c))
* **xmleditor:** show the document status in the headerbar ([a68151f](https://github.com/mpilhlt/pdf-tei-editor/commit/a68151fea16c4d6180505cda0dc341d70aa2a408))

# [0.85.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.84.1...v0.85.0) (2026-11-13)


### Bug Fixes

* **document-rules:** let the "both changed" sync notice record the sync ([971c403](https://github.com/mpilhlt/pdf-tei-editor/commit/971c403bb400947b105a56eea600188f469b4a8b))
* **tools:** keep menu items in their category ([014e4a5](https://github.com/mpilhlt/pdf-tei-editor/commit/014e4a5d360f00353dec635aa0054f8f6ace1b6a))


### Features

* **progress:** let a progress widget start minimized ([c8cc3d2](https://github.com/mpilhlt/pdf-tei-editor/commit/c8cc3d2fc3a9e06c8a16e76eb4ceeb6d2b946b9d))

## [0.84.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.84.0...v0.84.1) (2026-11-12)


### Bug Fixes

* **document-rules:** let annotators refresh outdated document rules ([01040de](https://github.com/mpilhlt/pdf-tei-editor/commit/01040de6fd6e1582ba097260d25bc4ed58f773bf))
* **document-rules:** refresh the document rules on drift instead of opening the rule editor ([343d03d](https://github.com/mpilhlt/pdf-tei-editor/commit/343d03dfcc9c43d5457027f5ee49623c695b7e86))

# [0.84.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.83.0...v0.84.0) (2026-11-12)


### Bug Fixes

* **document-rules:** detect a guide change merged upstream within two minutes ([797b1d0](https://github.com/mpilhlt/pdf-tei-editor/commit/797b1d0faf50eac992b264d03ed26685c05e423b))
* **tei-tools:** fold the header again when its fold is dropped ([d76e538](https://github.com/mpilhlt/pdf-tei-editor/commit/d76e538046cb00ece985c07742e8714c934532eb))


### Features

* **diagnostics-drawer:** one-click Apply fix for diagnostics with a fix ([acd631d](https://github.com/mpilhlt/pdf-tei-editor/commit/acd631d0182fad0cbdfe5b8c8edd8bdd20a5fd06))
* **document-rules:** check rule drift after loading an editable document ([a57c6e3](https://github.com/mpilhlt/pdf-tei-editor/commit/a57c6e3bd469aa64c4ca76193df8275714f4231a))
* **plugin-admin:** show README links in the Available tab ([b9da370](https://github.com/mpilhlt/pdf-tei-editor/commit/b9da370798164f09b5205f7321fc7cd9fc44c324))
* **unit-review:** show disputed reviews dotted red/green ([038f408](https://github.com/mpilhlt/pdf-tei-editor/commit/038f4087efd11eee2904d11d2179303f939bb504))
* **xmleditor:** declutter the editor status bar ([cf03bae](https://github.com/mpilhlt/pdf-tei-editor/commit/cf03baeaf61e2cce8b0fdb71ff18da4b50df35af))
* **xsl-viewer:** offer only the transformations that apply to the open document ([ca4b53f](https://github.com/mpilhlt/pdf-tei-editor/commit/ca4b53f6914cbc3354ebe2097f6e10c39350fdb6)), closes [#571](https://github.com/mpilhlt/pdf-tei-editor/issues/571)

# [0.83.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.82.0...v0.83.0) (2026-11-12)


### Bug Fixes

* **file-selection:** don't load a deleted version after deleting it ([fa74d5c](https://github.com/mpilhlt/pdf-tei-editor/commit/fa74d5cbffe3408a91234b5b0c09432620c9393f))
* **filedata:** queue file data reloads instead of dropping them ([b9a0510](https://github.com/mpilhlt/pdf-tei-editor/commit/b9a05105f731b11b26cd551417fb2263b4825dc9)), closes [#734](https://github.com/mpilhlt/pdf-tei-editor/issues/734)
* **locks:** keep the lock after a reload and say who holds a lock ([586942a](https://github.com/mpilhlt/pdf-tei-editor/commit/586942ab71fd8b4e90055ef025a8ca572654c31b)), closes [#742](https://github.com/mpilhlt/pdf-tei-editor/issues/742)
* **pdfviewer:** make PDF links non-interactive ([9e2ca2e](https://github.com/mpilhlt/pdf-tei-editor/commit/9e2ca2edad6f923a3066cfa6e6982955a4f34485))
* **plugin-admin:** show a spinner on the install button and notify when the install has finished ([fc56506](https://github.com/mpilhlt/pdf-tei-editor/commit/fc56506b1be54f30b5c3b20fc0b89506bb14261a))
* **plugins:** a runtime-installed plugin that fails to load keeps its id ([d0082df](https://github.com/mpilhlt/pdf-tei-editor/commit/d0082df1e8d1a82f89b6235f3fed1af4a6c04d0d))
* **plugins:** install packages that a plugin requires by direct reference ([f8017fb](https://github.com/mpilhlt/pdf-tei-editor/commit/f8017fb8110c6847dfad6260b5f06b13ffe6994c))
* **plugins:** installing a plugin replaces an unpacked version directory ([edf1936](https://github.com/mpilhlt/pdf-tei-editor/commit/edf19367c177f669552d8df41916e884d01cda30))
* **plugins:** update google-llm to 1.2.0 (rate-limit state) ([d36b76e](https://github.com/mpilhlt/pdf-tei-editor/commit/d36b76ebdf0318c52e0f969ad072351c51f3e84e)), closes [mpilhlt/pte-plugins#39](https://github.com/mpilhlt/pte-plugins/issues/39)
* **plugins:** update the first-party plugins to the rate-limit releases ([a74174e](https://github.com/mpilhlt/pdf-tei-editor/commit/a74174e65212bd9cb95c1c0da5fb062fb05cdfbd)), closes [mpilhlt/pte-plugins#36](https://github.com/mpilhlt/pte-plugins/issues/36) [#721](https://github.com/mpilhlt/pdf-tei-editor/issues/721)
* **xmleditor:** saving waits for an auto-save in flight and retries a dropped save ([18fde0d](https://github.com/mpilhlt/pdf-tei-editor/commit/18fde0d5905f75aa38527c5f003f931d8d8be20a))


### Features

* **diagnostics:** Delete button removes review marks and comments ([5f78e94](https://github.com/mpilhlt/pdf-tei-editor/commit/5f78e94a8729d24ff39d996142db2cb05a69c800))
* **diagnostics:** reviewers' Dismiss removes review and comment entries ([4f661c7](https://github.com/mpilhlt/pdf-tei-editor/commit/4f661c7f3fd0bc0dcb5f9978e418318c6a24928a))
* **document-rules:** alert dialogs for a created pull request and outdated rules ([a08c60f](https://github.com/mpilhlt/pdf-tei-editor/commit/a08c60f87c282c9bc34a9c46511c78850ae40bd8))
* **llm:** LLMProvider.for_user() hook for per-user providers ([4bcaf62](https://github.com/mpilhlt/pdf-tei-editor/commit/4bcaf62016e342295431697f357f5501a20503a3))
* **manual:** manual links, TOC drop-up and heading links in the user manual ([b1d83a8](https://github.com/mpilhlt/pdf-tei-editor/commit/b1d83a8a51011e9ead062354a60af82deb0d3a45)), closes [page#anchor](https://github.com/page/issues/anchor)
* **plugins:** open plugin pages with launch tokens instead of the session id ([f4eb517](https://github.com/mpilhlt/pdf-tei-editor/commit/f4eb517583de665c829de41fca5180cf6b0b18d2)), closes [#731](https://github.com/mpilhlt/pdf-tei-editor/issues/731) [#246](https://github.com/mpilhlt/pdf-tei-editor/issues/246)
* **plugins:** send the opening tab's session with plugin page requests ([73dae17](https://github.com/mpilhlt/pdf-tei-editor/commit/73dae176649f072cc295da059ac49bb54898aae5)), closes [#731](https://github.com/mpilhlt/pdf-tei-editor/issues/731)
* **unit-review:** accept units in which a reviewer applies an LLM fix ([2db8bd5](https://github.com/mpilhlt/pdf-tei-editor/commit/2db8bd5d028eb3e4ea8fe491de2b30380a35e24e))
* **unit-review:** color lint markers of reviewed lines like the review gutter ([2089f19](https://github.com/mpilhlt/pdf-tei-editor/commit/2089f1982fba1851dc32a097ccb959e670151ea5))

# [0.82.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.81.0...v0.82.0) (2026-11-10)


### Bug Fixes

* **auth:** stop accepting the password's SHA-256 hash as a login credential ([25008ed](https://github.com/mpilhlt/pdf-tei-editor/commit/25008ed847cf9559c7c8a10a60289de61e03d725)), closes [#246](https://github.com/mpilhlt/pdf-tei-editor/issues/246)
* **deps:** replace unused pytest-tap with tap-py ([ca60c84](https://github.com/mpilhlt/pdf-tei-editor/commit/ca60c84d6a67f84a7f66583cbc2ef76f98a909fc))
* **dev:** make browsers revalidate /src files on every load ([125a7c1](https://github.com/mpilhlt/pdf-tei-editor/commit/125a7c1dcae4dc9fdf7b7615633ce32b91b140b8))
* **document-rules:** rules editor workflow ([eba95cd](https://github.com/mpilhlt/pdf-tei-editor/commit/eba95cdc0c47b4b9c817e574b9ccbab7254e0ca9)), closes [#702](https://github.com/mpilhlt/pdf-tei-editor/issues/702)
* **inference-settings:** keep model rows compact with the copy button ([f13ff9a](https://github.com/mpilhlt/pdf-tei-editor/commit/f13ff9acaa4b7b8aa1a42c0841f198aa124e30f1))
* **llm:** identify API keys in the rate-limit state with the built-in hash ([3347a8c](https://github.com/mpilhlt/pdf-tei-editor/commit/3347a8cc6a7d8c9bc938e8fecf9ecf73441dd8ef))
* **llm:** match llm.free-models patterns against provider/model ids as well as labels ([cc30459](https://github.com/mpilhlt/pdf-tei-editor/commit/cc304592edafdd5288f9ac952661f3f885d00087))
* **llm:** prefer a user's own API key over the shared key ([6afc1b7](https://github.com/mpilhlt/pdf-tei-editor/commit/6afc1b721d639dcae032d3ed8c8a85d5854da191))
* **llm:** raise the OpenAI-compatible completion timeout to 180 s ([6158177](https://github.com/mpilhlt/pdf-tei-editor/commit/6158177340f3b1a8856195bcc3a35def126f8eb9))
* **plugins:** editable plugin installs take precedence over runtime-installed versions ([95f3da7](https://github.com/mpilhlt/pdf-tei-editor/commit/95f3da7a17e81278b16126ec592d91b71aaa3a30))
* **tei-tools:** shrink the revision history date column and wrap its timestamp ([df614f4](https://github.com/mpilhlt/pdf-tei-editor/commit/df614f42610bcb197af8b55d180635f6b00dd118))


### Features

* **auth:** personal access tokens for API authentication ([de3c8ea](https://github.com/mpilhlt/pdf-tei-editor/commit/de3c8ea9eb85872c5a6654dc9456583972fd782a)), closes [#709](https://github.com/mpilhlt/pdf-tei-editor/issues/709)
* **backup-restore:** log in with an access token; document API_TOKEN as the default ([07c1a60](https://github.com/mpilhlt/pdf-tei-editor/commit/07c1a604c30649dca79ec2d3efe89067e3540879))
* **batch-extract:** select single documents with --doc in extract-only mode ([64cff68](https://github.com/mpilhlt/pdf-tei-editor/commit/64cff68c5ba1a1161ad2d196740f27caa66db65f))
* **delete:** delete the current version with its exclusive history ([28c56dd](https://github.com/mpilhlt/pdf-tei-editor/commit/28c56dda24659452f4f55838ba42b4d31785a1f1))
* **dev:** reload the dev server on changes to plugins outside the project ([984d9a6](https://github.com/mpilhlt/pdf-tei-editor/commit/984d9a60541517df314b3f8e75ea9a146d1b4b42))
* **diagnostics:** color unit review entries like the review gutter ([9127018](https://github.com/mpilhlt/pdf-tei-editor/commit/912701854c2a1d625b09a6e28c52b0f4015dfc35))
* **inference-settings:** admin button to copy a model's full id ([afbd961](https://github.com/mpilhlt/pdf-tei-editor/commit/afbd96196b1f8b5ceadc6de353cf9471e4bd6b1e))
* **llm:** recognize rate limits and exhausted quotas of LLM services ([9a8b9d3](https://github.com/mpilhlt/pdf-tei-editor/commit/9a8b9d3d46cff592ea4ff97f0f3224fe3e966e15)), closes [#721](https://github.com/mpilhlt/pdf-tei-editor/issues/721)
* **xmleditor:** group the right toolbar into history & review, import & export and plugin sections ([504ce28](https://github.com/mpilhlt/pdf-tei-editor/commit/504ce28f73389c4b5c2b6096f27a8144b58a228e))

# [0.81.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.80.0...v0.81.0) (2026-11-04)


### Bug Fixes

* **access-control:** defer permission checks until the mode is loaded ([345e37e](https://github.com/mpilhlt/pdf-tei-editor/commit/345e37e352933311391a010e3c15aed33a0a788f)), closes [#654](https://github.com/mpilhlt/pdf-tei-editor/issues/654)
* **diagnostics-drawer:** check LLM review suggestions that arrive with review marks ([a5c95ca](https://github.com/mpilhlt/pdf-tei-editor/commit/a5c95ca631d63b14940072ae18ec6228b9404df7))
* **diagnostics-drawer:** check only added diagnostics that have a fix ([1af84b4](https://github.com/mpilhlt/pdf-tei-editor/commit/1af84b405ea47967ec28ab4d6a52f54b0f221260))
* **document-people:** do not unfold the header when adding a person ([9ae3628](https://github.com/mpilhlt/pdf-tei-editor/commit/9ae362888a573818293547a670b3f29182bd162a))
* **document-people:** keep the header's fold state when adding a person ([84ef958](https://github.com/mpilhlt/pdf-tei-editor/commit/84ef958c166cf0d4e65311bba8e7ec9cca672237))
* **info:** point "Edit on GitHub" at the devel branch ([80c05ce](https://github.com/mpilhlt/pdf-tei-editor/commit/80c05cea1ceb3c0d8d6df8828198b7818382e40e)), closes [#659](https://github.com/mpilhlt/pdf-tei-editor/issues/659)
* **llm:** apply the model filter only to providers using the shared key ([5facaf8](https://github.com/mpilhlt/pdf-tei-editor/commit/5facaf8bf9c1cbcacf365e2cd42a8de7b301eea1)), closes [#685](https://github.com/mpilhlt/pdf-tei-editor/issues/685)
* **plugins:** drop runtime-installed plugins whose site directory is gone ([635d76c](https://github.com/mpilhlt/pdf-tei-editor/commit/635d76c0c0e652b65c1f89860cb87d2463b818e6))
* **unit-review:** keep the popover open when picking an @-mention ([554fadb](https://github.com/mpilhlt/pdf-tei-editor/commit/554fadb9402ded9e1697a27d4bb0b4445884c0ee)), closes [#697](https://github.com/mpilhlt/pdf-tei-editor/issues/697)
* **xmleditor:** keep the header folded when a unit review is recorded ([685ade0](https://github.com/mpilhlt/pdf-tei-editor/commit/685ade0a580a2054a281a0ea30a46fe291706a5b)), closes [#660](https://github.com/mpilhlt/pdf-tei-editor/issues/660)


### Features

* **config:** encrypt masked config.json values at rest ([2222249](https://github.com/mpilhlt/pdf-tei-editor/commit/22222491d833c709b5be7654aea24c7d332dacb5)), closes [#667](https://github.com/mpilhlt/pdf-tei-editor/issues/667)
* **document-rules:** open the Edit document rules menu from the Overrides active label ([90ea3cb](https://github.com/mpilhlt/pdf-tei-editor/commit/90ea3cbd88c8c54e4e9747f024fcfce28ce7bec0)), closes [#686](https://github.com/mpilhlt/pdf-tei-editor/issues/686)
* **document-rules:** send override notes with machine rule updates and upstream proposals ([187b022](https://github.com/mpilhlt/pdf-tei-editor/commit/187b022eb41c893db35443f2f1f5eb783c1337b5)), closes [#687](https://github.com/mpilhlt/pdf-tei-editor/issues/687)
* **gc:** run garbage collection as a registry of tasks with per-task statistics ([c13ed60](https://github.com/mpilhlt/pdf-tei-editor/commit/c13ed602ab924c253ddfe351a44fc356a89ed068)), closes [#665](https://github.com/mpilhlt/pdf-tei-editor/issues/665) [#664](https://github.com/mpilhlt/pdf-tei-editor/issues/664)
* people dialog with direct messages; scroll to and check added diagnostics ([ee31587](https://github.com/mpilhlt/pdf-tei-editor/commit/ee31587706df4b54af4b6966aad16be354b05355)), closes [#689](https://github.com/mpilhlt/pdf-tei-editor/issues/689) [#688](https://github.com/mpilhlt/pdf-tei-editor/issues/688) [#688](https://github.com/mpilhlt/pdf-tei-editor/issues/688) [#689](https://github.com/mpilhlt/pdf-tei-editor/issues/689)

# [0.80.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.79.0...v0.80.0) (2026-11-03)


### Bug Fixes

* **document-rules:** replace blank-line regexes with linear string scans (CodeQL polynomial regex, Refs [#681](https://github.com/mpilhlt/pdf-tei-editor/issues/681)) ([1463d0f](https://github.com/mpilhlt/pdf-tei-editor/commit/1463d0f5d0f0f3c0b8f4b67d126ec3c14f2cf364))
* **document-rules:** select a new override for the layer it was created for when the layer switches meanwhile (Refs [#666](https://github.com/mpilhlt/pdf-tei-editor/issues/666)) ([88b19e3](https://github.com/mpilhlt/pdf-tei-editor/commit/88b19e38f96719467bc41b76c059df4cb3810d01))
* **security:** bound markdown link regex, parse ATX headings without backtracking, keep exception text out of the extensions bundle (CodeQL, Refs [#681](https://github.com/mpilhlt/pdf-tei-editor/issues/681)) ([78b082e](https://github.com/mpilhlt/pdf-tei-editor/commit/78b082e705c2ddb011e1547aa235e2862e8bcdd5))
* **security:** parse ATX headings by string scan, keep exception text out of rendered template errors (CodeQL, Refs [#681](https://github.com/mpilhlt/pdf-tei-editor/issues/681)) ([54f4920](https://github.com/mpilhlt/pdf-tei-editor/commit/54f49207a8e6855ccd08507dbeac4c9c4010f84e))


### Features

* **document-rules:** open GitHub pull requests for rule proposals ([#666](https://github.com/mpilhlt/pdf-tei-editor/issues/666), phase 4b) ([#673](https://github.com/mpilhlt/pdf-tei-editor/issues/673)) ([fe20833](https://github.com/mpilhlt/pdf-tei-editor/commit/fe20833bd14e59238f04c7c99cc75e65ee3a9896))
* **document-rules:** paired upstream proposals as a patch ([#666](https://github.com/mpilhlt/pdf-tei-editor/issues/666), phase 4) ([#672](https://github.com/mpilhlt/pdf-tei-editor/issues/672)) ([d8b44c8](https://github.com/mpilhlt/pdf-tei-editor/commit/d8b44c887f402e3927e6892d157d03ea0aa0ad3b))
* **document-rules:** sync status between human and machine rules ([#666](https://github.com/mpilhlt/pdf-tei-editor/issues/666), phase 2) ([#670](https://github.com/mpilhlt/pdf-tei-editor/issues/670)) ([d4fee10](https://github.com/mpilhlt/pdf-tei-editor/commit/d4fee10df25c241283c7c872fa358869daf1c8ea))
* **document-rules:** two-layer editor with human and machine rules ([#666](https://github.com/mpilhlt/pdf-tei-editor/issues/666), phase 1) ([#668](https://github.com/mpilhlt/pdf-tei-editor/issues/668)) ([25de236](https://github.com/mpilhlt/pdf-tei-editor/commit/25de236a51ea7a0aaa99f360258f20f0e8bf649b))
* **document-rules:** update machine rules from the guide with a language model ([#666](https://github.com/mpilhlt/pdf-tei-editor/issues/666), phase 3) ([#671](https://github.com/mpilhlt/pdf-tei-editor/issues/671)) ([566922c](https://github.com/mpilhlt/pdf-tei-editor/commit/566922c9d12ad9f78e3761cfee65e65cc12ada99))
* **document-rules:** update to upstream after a merged proposal ([#666](https://github.com/mpilhlt/pdf-tei-editor/issues/666)) ([#675](https://github.com/mpilhlt/pdf-tei-editor/issues/675)) ([923a863](https://github.com/mpilhlt/pdf-tei-editor/commit/923a8637947a95bf739356a659195d369aa38ab9))
* **plugins:** HTML templates for backend plugin frontend extensions ([#677](https://github.com/mpilhlt/pdf-tei-editor/issues/677)) ([18e7235](https://github.com/mpilhlt/pdf-tei-editor/commit/18e7235a8e15d89f1e2bf57792e86285089f1b02)), closes [#666](https://github.com/mpilhlt/pdf-tei-editor/issues/666)

# [0.79.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.78.0...v0.79.0) (2026-10-25)


### Bug Fixes

* **access-control:** defer owner check until file data index is loaded ([c26230d](https://github.com/mpilhlt/pdf-tei-editor/commit/c26230dfe0e32c32822404833d373090aa76975e)), closes [#646](https://github.com/mpilhlt/pdf-tei-editor/issues/646)
* **diagnostics:** do not expand the drawer when the XML editor is focused ([2b4349e](https://github.com/mpilhlt/pdf-tei-editor/commit/2b4349e64f53236b0dcd60e58bb3fd0d61f67c63)), closes [#642](https://github.com/mpilhlt/pdf-tei-editor/issues/642)
* **diagnostics:** stop endless re-merging of diagnostics between sources ([dac945f](https://github.com/mpilhlt/pdf-tei-editor/commit/dac945f4a181143ff8bea0b8fc6facec1f1bb5d0)), closes [#647](https://github.com/mpilhlt/pdf-tei-editor/issues/647)
* **document-rules:** editor and overrides target the machine rules ([097fff0](https://github.com/mpilhlt/pdf-tei-editor/commit/097fff0530527a1bce0b99db25b240d6482c93cc)), closes [#645](https://github.com/mpilhlt/pdf-tei-editor/issues/645)
* **statusbar:** review meter and comments counter only show the diagnostics drawer ([8b75156](https://github.com/mpilhlt/pdf-tei-editor/commit/8b75156139f0e850b267d0004961835afcb89b28))
* **unit-comments:** restore goToNextOpen for the status-bar meter ([30647bd](https://github.com/mpilhlt/pdf-tei-editor/commit/30647bd082c76c51252f8d86578e7cda5c9038da)), closes [#644](https://github.com/mpilhlt/pdf-tei-editor/issues/644)
* **unit-comments:** the open comments counter also goes to the next open comment ([fa5c755](https://github.com/mpilhlt/pdf-tei-editor/commit/fa5c755ffbf63bf1e552dd68982b883d02dd17b1)), closes [#650](https://github.com/mpilhlt/pdf-tei-editor/issues/650) [#651](https://github.com/mpilhlt/pdf-tei-editor/issues/651) [#650](https://github.com/mpilhlt/pdf-tei-editor/issues/650) [#651](https://github.com/mpilhlt/pdf-tei-editor/issues/651) [#644](https://github.com/mpilhlt/pdf-tei-editor/issues/644)
* **unit-review:** keyboard shortcuts mark only the unit at the cursor ([98612ca](https://github.com/mpilhlt/pdf-tei-editor/commit/98612ca373ca2a142288d691a6743c43a674182d)), closes [#641](https://github.com/mpilhlt/pdf-tei-editor/issues/641)
* **xml-annotation:** keep keyboard shortcuts working in visual mode ([b1ed356](https://github.com/mpilhlt/pdf-tei-editor/commit/b1ed3568ece128da3201a2c4088b7529430de206)), closes [#641](https://github.com/mpilhlt/pdf-tei-editor/issues/641)


### Features

* make URLs in comments clickable ([1326efe](https://github.com/mpilhlt/pdf-tei-editor/commit/1326efe7c80668235897fb04bebf21889640e8c3)), closes [#643](https://github.com/mpilhlt/pdf-tei-editor/issues/643)

# [0.78.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.77.2...v0.78.0) (2026-10-25)


### Bug Fixes

* diagnostics drawer flicker, draft prompt after a read-only document reloads ([6f4dcd2](https://github.com/mpilhlt/pdf-tei-editor/commit/6f4dcd206ea054100d8404c48bec8cc3a7b56ffb))
* **diagnostics:** keep checked diagnostics across replacements of the diagnostic set ([519f504](https://github.com/mpilhlt/pdf-tei-editor/commit/519f5044cf5557131ceaa91b9f5db732e7550b20))
* hide status bar widgets when they appear or grow, separators with their neighbour ([bcd3321](https://github.com/mpilhlt/pdf-tei-editor/commit/bcd3321f186b2f74eec83c61a56447b7bdc888ae))
* mark ancestor versions with an arrow, no highlight without diff ([da9cfb6](https://github.com/mpilhlt/pdf-tei-editor/commit/da9cfb6618934d05f3f6d2da57b83382c1312d9c))
* read the document history from teiHeader/revisionDesc only ([eccc5d4](https://github.com/mpilhlt/pdf-tei-editor/commit/eccc5d47e0ab9241a9433be682bcc71ac5f213bd))
* **security:** parse user XML without entity expansion, harden flagged regexes ([6ec4253](https://github.com/mpilhlt/pdf-tei-editor/commit/6ec4253c129e32e2eb695abdfe425de07a6cbac2)), closes [#634](https://github.com/mpilhlt/pdf-tei-editor/issues/634)
* send review messages to the nearest owner in the version lineage who is not the reviewer ([31648f6](https://github.com/mpilhlt/pdf-tei-editor/commit/31648f6e3850355267b798ed72c72fd3823b8641))
* **tests:** import fixture files before the server starts ([50db5de](https://github.com/mpilhlt/pdf-tei-editor/commit/50db5dea2a2d2151acaa37d1e29e9053aedaa372)), closes [#636](https://github.com/mpilhlt/pdf-tei-editor/issues/636)
* **unit-review:** diagnostics re-render loop, marking in annotation mode ([f193594](https://github.com/mpilhlt/pdf-tei-editor/commit/f19359411b8fb681fb66d7aae5d52130d073ba90))
* **unit-review:** fold and protect standOff, skip empty elements when finding units ([9e55e76](https://github.com/mpilhlt/pdf-tei-editor/commit/9e55e76c9761527fd476625c96812cfc2b870af7))
* **unit-review:** keep marks with their units when identical units are renumbered ([e3e1cd2](https://github.com/mpilhlt/pdf-tei-editor/commit/e3e1cd290a490dba90f4536a4834e259fc550371))
* **unit-review:** no lint hover tooltip for review diagnostics ([c604433](https://github.com/mpilhlt/pdf-tei-editor/commit/c604433bbf3dfb1ffc537c9ca270c903b21a8bc0))
* **unit-review:** offer annotators only "Open review" on review diagnostics ([5225199](https://github.com/mpilhlt/pdf-tei-editor/commit/5225199d48c827017e2dd99ce6782fcc0a671c3f))


### Features

* **backend-plugins:** open url_openable plugin endpoints from a link ([55fd5b9](https://github.com/mpilhlt/pdf-tei-editor/commit/55fd5b9edb587eecf3400af2de79387b8c4cdef7))
* draw the version lineage in the compare menu with CSS ([c2c40dd](https://github.com/mpilhlt/pdf-tei-editor/commit/c2c40dddf431ea6e1eab19d2d1fdcabd044096a2))
* freeze superseded versions and chain revision hashes ([2c4c147](https://github.com/mpilhlt/pdf-tei-editor/commit/2c4c147ca0bdf5c115af889268ab3174ccad06e3)), closes [#207](https://github.com/mpilhlt/pdf-tei-editor/issues/207)
* group compare menu versions by lineage ([f163cad](https://github.com/mpilhlt/pdf-tei-editor/commit/f163cad2ce39e11e4f5914839a195a464453d6cd))
* **inference:** confirm before an admin changes the default model for all users ([3defaf9](https://github.com/mpilhlt/pdf-tei-editor/commit/3defaf92724b67f1f67a576bb92cbbf04e8a5357))
* list all versions as a lineage tree in the Target XML menu ([ed4d504](https://github.com/mpilhlt/pdf-tei-editor/commit/ed4d504d7502fce31f2643d3bada4d78270b23be))
* message index of reviews and comments addressed to users ([91ffdcf](https://github.com/mpilhlt/pdf-tei-editor/commit/91ffdcf4dbb98fc3042c4aa7f65bb7f7cf1d97d1))
* messages API, replies to comment threads without edit access, merge on save ([08c7d08](https://github.com/mpilhlt/pdf-tei-editor/commit/08c7d0873f47e05b162beed5ea34fe89e8b79bb1))
* messages menu, dialog and badge, mention autocomplete, replies in the comment popover ([3c82d56](https://github.com/mpilhlt/pdf-tei-editor/commit/3c82d5694561a443c1e4efdca9870c49c7e9bc6c))
* **messages:** notify reviewers when a revision is saved with status in-review ([d04920c](https://github.com/mpilhlt/pdf-tei-editor/commit/d04920cf12309ca50ef6d59306fd34b7ef248c5d))
* review and comment documents without edit access; badge, gutter and popover fixes ([91d0533](https://github.com/mpilhlt/pdf-tei-editor/commit/91d053362301517f27be07ce7a6ead279313774d))
* unit review mode for marking document units as reviewed OK or not OK ([b0dabc9](https://github.com/mpilhlt/pdf-tei-editor/commit/b0dabc9acf22b2ff14fd05d621b3bc8ea9dd076f))
* **unit-comments:** comments on elements, stored stand-off ([952135f](https://github.com/mpilhlt/pdf-tei-editor/commit/952135f2de89799b3ed1e6179acd9988ebb67021))
* **unit-comments:** show other users' comment threads live in the owner's open copy ([e9f5249](https://github.com/mpilhlt/pdf-tei-editor/commit/e9f5249542ab43c8d8f94c6344fb521b1081c669))
* **unit-review:** ask to check units again that were changed after a not-OK review ([0ccc450](https://github.com/mpilhlt/pdf-tei-editor/commit/0ccc4509a2f3df28d8eb1086beda3b08661ac1ae))
* **unit-review:** automatic review mode, reviews-only popover for annotators, read-only view follows saves ([b11f189](https://github.com/mpilhlt/pdf-tei-editor/commit/b11f189a1c366f4080c73af20fbb73b191cc5b89))
* **unit-review:** review button row in the editor context menu ([8db5f73](https://github.com/mpilhlt/pdf-tei-editor/commit/8db5f73e8037139840bd95f8c10b6f56eff1d7e7))
* **unit-review:** show other reviewers' marks live in the owner's open copy ([d981040](https://github.com/mpilhlt/pdf-tei-editor/commit/d981040aae1b2dcfe5371e747652eb0be1e36722))
* **xmleditor:** update read-only documents in place after other users' saves ([da591fc](https://github.com/mpilhlt/pdf-tei-editor/commit/da591fc09f419bfb3903ddc3dc4cbcc6d62f5e41))


### Performance Improvements

* **docker:** keep dependency layers cached across releases ([2f0cc03](https://github.com/mpilhlt/pdf-tei-editor/commit/2f0cc0359c5d154749e7d55a68b9b190818b0024))

## [0.77.2](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.77.1...v0.77.2) (2026-10-23)


### Bug Fixes

* **llm:** show providers whose models cannot be listed instead of dropping them ([2a265ab](https://github.com/mpilhlt/pdf-tei-editor/commit/2a265ab84c939da9dcc857293128a79bf16640ee))

## [0.77.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.77.0...v0.77.1) (2026-10-23)


### Bug Fixes

* **llm:** let non-admins use all models of providers running on their own key ([59b8bfe](https://github.com/mpilhlt/pdf-tei-editor/commit/59b8bfe0bd3e8c638835505517a7c37f4b46bffe))

# [0.77.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.76.0...v0.77.0) (2026-10-23)


### Bug Fixes

* **annotation-review:** repair unescaped quotes and invalid escapes in LLM JSON ([a27b679](https://github.com/mpilhlt/pdf-tei-editor/commit/a27b67915f18ba695c34556c83339732dde81e79))
* **backup-restore:** apply restores by recycling the workers, inside the data volume ([7315d20](https://github.com/mpilhlt/pdf-tei-editor/commit/7315d205fb63c9e5ad4deb5a27290424744cc5ac))
* **build:** bundle the icons of plugins installed as packages ([98e3923](https://github.com/mpilhlt/pdf-tei-editor/commit/98e3923a0b342bd2a8db929253fe259fcfe99da8)), closes [#588](https://github.com/mpilhlt/pdf-tei-editor/issues/588)
* **db:** recover the metadata.db connection pool after "disk I/O error" ([c6229b4](https://github.com/mpilhlt/pdf-tei-editor/commit/c6229b4fa1fa378c2504d0f9c2ac542d62981d7a)), closes [#589](https://github.com/mpilhlt/pdf-tei-editor/issues/589)
* **deps:** declare cryptography and httpx, which came in through plugin dependencies ([2f29548](https://github.com/mpilhlt/pdf-tei-editor/commit/2f2954834f8f50e612701248bf65bb68f8a1eab8))
* **deps:** pin the plugins to the pte-plugins main commit ([c56888c](https://github.com/mpilhlt/pdf-tei-editor/commit/c56888c2d56d342a505660ba4e32bb180e64f406)), closes [pte-plugins#1](https://github.com/pte-plugins/issues/1)
* eliminate deadlock between SSEService and SSELogHandler ([7855e9f](https://github.com/mpilhlt/pdf-tei-editor/commit/7855e9fbe3bb056a0709c726a7ad251db022a2aa))
* end requests cancelled at server shutdown without an ASGI traceback ([#606](https://github.com/mpilhlt/pdf-tei-editor/issues/606)) ([eaed62c](https://github.com/mpilhlt/pdf-tei-editor/commit/eaed62cbc81f63dca39b94e2a6288f7c9178e15a))
* **plugins:** apply plugin enable/disable in all worker processes ([4321f45](https://github.com/mpilhlt/pdf-tei-editor/commit/4321f453ded7a930eddc0f93048c7947b20a6721))
* rename "Manage Users & Roles" menu entry to "Manage Access & Projects" ([f4e1262](https://github.com/mpilhlt/pdf-tei-editor/commit/f4e12622b4a42290649cb11a518e10364d0595d1))
* require admin role for config writes, show unset shared API keys in the config editor ([45ec9e8](https://github.com/mpilhlt/pdf-tei-editor/commit/45ec9e81774371528c0369f248995165f56d3735))
* **validation:** fall back to core teiHeader schema when document schema is unreachable ([1ee2b10](https://github.com/mpilhlt/pdf-tei-editor/commit/1ee2b10da72f5b9181a6711a2b43995861f107b5))
* **xml-editor:** offer xml:lang in the visual mode attribute editor ([8a767a2](https://github.com/mpilhlt/pdf-tei-editor/commit/8a767a258491b846c03adecabe3ea4abc56f5fb1))


### Features

* **annotation-guide:** table of contents drop-up in the drawer footer ([6da7e69](https://github.com/mpilhlt/pdf-tei-editor/commit/6da7e6985b97e9736ff25429543ff79b80744df6))
* **backup-restore:** record the app version in backups and refuse incompatible restores ([#607](https://github.com/mpilhlt/pdf-tei-editor/issues/607)) ([6f1f166](https://github.com/mpilhlt/pdf-tei-editor/commit/6f1f166545b5953c870a0fe340e1560b41a602ba))
* **config-editor:** delete plugin settings and clear hidden values ([5329052](https://github.com/mpilhlt/pdf-tei-editor/commit/5329052b651f0725f463fb75f98aed25e4b50648))
* install missing Python packages of runtime-installed plugins (PTE_PLUGIN_INSTALL_DEPENDENCIES) ([806b121](https://github.com/mpilhlt/pdf-tei-editor/commit/806b12168471e874d1a94335c9c6ecd7ae113a82))
* **plugins:** install plugins at runtime from GitHub releases ([a51b5f1](https://github.com/mpilhlt/pdf-tei-editor/commit/a51b5f125c64647923110cfd9cef94a2d83f8f77)), closes [#574](https://github.com/mpilhlt/pdf-tei-editor/issues/574)
* reload all clients after a restore or a plugin change, then show why ([9779251](https://github.com/mpilhlt/pdf-tei-editor/commit/9779251010d7748c50e1e400ed3ac446128291f7))
* remove all of a user's API keys at once from the API Keys dialog ([e785f98](https://github.com/mpilhlt/pdf-tei-editor/commit/e785f980a36f59b2822b3d7dba3c101ad2da9c31))
* **secrets:** unregister secret services ([b7b3844](https://github.com/mpilhlt/pdf-tei-editor/commit/b7b3844ddc4c20c687d4383b5fa410813a6c93d2)), closes [#583](https://github.com/mpilhlt/pdf-tei-editor/issues/583)

# [0.76.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.75.0...v0.76.0) (2026-10-20)


### Bug Fixes

* decoration order when an empty badge fills an annotation's content ([af62b2f](https://github.com/mpilhlt/pdf-tei-editor/commit/af62b2fcd0b06406eaccd51e665624fde6e2314a))
* read child elements of <mixed> content models in RelaxNGParser ([15628b2](https://github.com/mpilhlt/pdf-tei-editor/commit/15628b20a4ff7b573d624572eab5d0a6250ec334))


### Features

* clickable badges for empty annotation elements ([01d7b8c](https://github.com/mpilhlt/pdf-tei-editor/commit/01d7b8c5d67d347adb4d4dc8ca023647c4b34017))
* shared annotation chip generator for plugins ([dab4aac](https://github.com/mpilhlt/pdf-tei-editor/commit/dab4aac61cd49d8eedb462f98715ce967a912897))

# [0.75.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.74.0...v0.75.0) (2026-10-20)


### Bug Fixes

* **extraction:** lift the extraction blocker while the API key dialog is open ([ea90aaa](https://github.com/mpilhlt/pdf-tei-editor/commit/ea90aaabdd47191dc470ddf673f0d7aa98ee19e4))
* **search:** ask pdfSearch.fallback handlers for elements without text ([88c9a9c](https://github.com/mpilhlt/pdf-tei-editor/commit/88c9a9c5f7792bdbfe20a88d671e815b3ed0711c))
* **search:** autosearch the element at the cursor outside the navigation elements ([c5e4615](https://github.com/mpilhlt/pdf-tei-editor/commit/c5e461596e982d08134b6c8e0e895c683c77d602))
* **secrets:** add missing semicolon that broke the importmap build and regenerate the plugin registry ([736a8be](https://github.com/mpilhlt/pdf-tei-editor/commit/736a8be5bf7283ae42c5570e3055a2873c0e7b21))


### Features

* let plugins register bundled copies of their schemas ([5b23cc0](https://github.com/mpilhlt/pdf-tei-editor/commit/5b23cc0fb3b7486f2ceb0a5732d120941a7fe15d))
* **llm:** add image input to LLM providers ([a19bd59](https://github.com/mpilhlt/pdf-tei-editor/commit/a19bd592d3985075b83df68f43d3415e3647396e))
* **llm:** let provider plugins register without a configured key and use per-user keys ([ce30952](https://github.com/mpilhlt/pdf-tei-editor/commit/ce30952c23da6a661af5cb7bcf3bd162973c5569))
* **plugins:** load external plugins as packages with relative imports ([a1bc29c](https://github.com/mpilhlt/pdf-tei-editor/commit/a1bc29ce4d480be3f5ac34ce481fc94041ab0f95))
* **plugins:** read plugin version and compatible editor versions from pte-plugin.json ([af71ead](https://github.com/mpilhlt/pdf-tei-editor/commit/af71ead73908ede95a1aa37c94cd80b7f753b6ee))
* **plugins:** require pte-plugin.json marker for external plugins ([194a1f4](https://github.com/mpilhlt/pdf-tei-editor/commit/194a1f419a67ebd320c9cea9ededb598ec5d55b4))
* **plugins:** show a README link from the manifest in the plugin manager ([51f2340](https://github.com/mpilhlt/pdf-tei-editor/commit/51f2340a71b9ca2281484dfc6029cca738f06138))
* **search:** let plugins provide a fallback for Autosearch via pdfSearch.fallback ([71a6ac3](https://github.com/mpilhlt/pdf-tei-editor/commit/71a6ac376d5e96c8afbe034e9dd67b8211d267df))
* **secrets:** encrypted per-user API keys with REST API, prompt in the app and CLI ([865ad86](https://github.com/mpilhlt/pdf-tei-editor/commit/865ad86fab18d34c494455759b8701febe0aadc7))

# [0.74.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.73.2...v0.74.0) (2026-10-19)


### Bug Fixes

* **help:** keep help icon visible while the diagnostics drawer is open ([16863d5](https://github.com/mpilhlt/pdf-tei-editor/commit/16863d5d6323c49cda61156e9923b78daa06fd7c)), closes [#549](https://github.com/mpilhlt/pdf-tei-editor/issues/549)


### Features

* **annotation-progress:** add dashboard box with progress rings ([2eba3af](https://github.com/mpilhlt/pdf-tei-editor/commit/2eba3af2a372851028aecfe9c0513aa71bf168dd))
* **dashboard:** add login dashboard host plugin ([cc85c25](https://github.com/mpilhlt/pdf-tei-editor/commit/cc85c25f9ebc27e5cfd3762ee6f047724b3c5f70))
* **edit-history:** add "Recent edits" dashboard box and all-projects view ([f5fe774](https://github.com/mpilhlt/pdf-tei-editor/commit/f5fe7742cb376cc039bad7251196c808f3a7f65c))
* **recent-documents:** add "Recently edited" dashboard box ([bd0d062](https://github.com/mpilhlt/pdf-tei-editor/commit/bd0d062d16018e4a2b546447a6aaffc382a4bae6))
* **review-queue:** add "Waiting for review" dashboard box ([fbf4387](https://github.com/mpilhlt/pdf-tei-editor/commit/fbf4387332faaf9a55b1bee7486f3523da145319))

## [0.73.2](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.73.1...v0.73.2) (2026-10-19)


### Bug Fixes

* **pdfviewer:** strip title tooltip from whole annotation layer, not just linked anchors ([4ad5a18](https://github.com/mpilhlt/pdf-tei-editor/commit/4ad5a180f82a5d21e87d0c3d15ef0ea33290a9c6))

## [0.73.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.73.0...v0.73.1) (2026-10-18)


### Bug Fixes

* **pdfviewer:** open PDF links in new tab, stop title tooltip bleed-through ([5732f51](https://github.com/mpilhlt/pdf-tei-editor/commit/5732f513233bc9434080dfac8592f326f95e94ba))

# [0.73.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.72.0...v0.73.0) (2026-10-18)


### Bug Fixes

* **annotation-review:** drop findings that nest an element in itself ([#548](https://github.com/mpilhlt/pdf-tei-editor/issues/548)) ([db68018](https://github.com/mpilhlt/pdf-tei-editor/commit/db68018cb7df4aa8605a35b8e6c8b2c67fb498ad))
* **llm:** report Gemini connection failures instead of crashing the review ([#551](https://github.com/mpilhlt/pdf-tei-editor/issues/551)) ([28ca9fc](https://github.com/mpilhlt/pdf-tei-editor/commit/28ca9fc534bec573296b611cd313431610d00718))


### Features

* **annotation-review:** keep review suggestions across page reloads ([#550](https://github.com/mpilhlt/pdf-tei-editor/issues/550)) ([53939fc](https://github.com/mpilhlt/pdf-tei-editor/commit/53939fc83cae5b3c53cfe95886a17a5a2d040a00))
* **llamore:** run LLamore extraction on the configured LLM model ([1386cc2](https://github.com/mpilhlt/pdf-tei-editor/commit/1386cc286766446cfcbd326b381963e7fab1e7b4))
* **xmleditor:** list diagnostics in a drawer with apply and dismiss ([#549](https://github.com/mpilhlt/pdf-tei-editor/issues/549)) ([c2fbca7](https://github.com/mpilhlt/pdf-tei-editor/commit/c2fbca7217cc0488e4f5288bea4226d5ed222030))

# [0.72.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.71.1...v0.72.0) (2026-10-15)


### Bug Fixes

* **pdfviewer:** correct autosearch scroll when the match is not in view ([9fc6cda](https://github.com/mpilhlt/pdf-tei-editor/commit/9fc6cda844bc82914a617e49bf2166db2bc8d6a2))
* **pdfviewer:** don't restore saved scroll position over an autosearch match ([52334e1](https://github.com/mpilhlt/pdf-tei-editor/commit/52334e1290d6e4786bbe76204acac6eb061032ec))
* **pdfviewer:** scroll to autosearch match from current position ([513fd6a](https://github.com/mpilhlt/pdf-tei-editor/commit/513fd6a0bf82ece2f1662417df5c03cf0fcd4ced))


### Features

* **metadata-extraction:** admin endpoint to backfill missing metadata in a collection ([#544](https://github.com/mpilhlt/pdf-tei-editor/issues/544)) ([7034fce](https://github.com/mpilhlt/pdf-tei-editor/commit/7034fcea9ca7ac68d230527082b085ede41a916b))
* **tei-header-editor:** "Show source" button per field; autosearch only in /TEI/text ([#543](https://github.com/mpilhlt/pdf-tei-editor/issues/543)) ([d892175](https://github.com/mpilhlt/pdf-tei-editor/commit/d892175b567731ac255972de1a309d3c9887f553))
* **tei:** declare document language in teiHeader/profileDesc/langUsage ([3c4747d](https://github.com/mpilhlt/pdf-tei-editor/commit/3c4747dcd7127b3a23afbb5fbb686ab807aa8abd))

## [0.71.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.71.0...v0.71.1) (2026-10-14)


### Bug Fixes

* **annotation-review:** match scoped findings in the reviewed node ([53c6264](https://github.com/mpilhlt/pdf-tei-editor/commit/53c62646d496e17ad81fc702520ca11613eaa9ba))
* **annotation:** offer all schema values for attributes split across choice groups ([#538](https://github.com/mpilhlt/pdf-tei-editor/issues/538)) ([ba30883](https://github.com/mpilhlt/pdf-tei-editor/commit/ba308831bfc74004c1e519536220bf9f6ebf5a98))
* **annotation:** show all variants in chip palette dropdown ([98487b4](https://github.com/mpilhlt/pdf-tei-editor/commit/98487b4a2de26f4bc1519a495dcebbfe5f0765a9))

# [0.71.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.70.0...v0.71.0) (2026-10-14)


### Bug Fixes

* **annotation-review:** make Gemini Flash-Lite reviews reliable ([75a408a](https://github.com/mpilhlt/pdf-tei-editor/commit/75a408aee6043f95958446b0217a6b6c4584334f))
* keep focus mode on the node after accepting or rejecting a merge ([27ba754](https://github.com/mpilhlt/pdf-tei-editor/commit/27ba754ab5f94501c7b7858e00d0e432b180faee))
* **llm:** hide models non-admins cannot use, make free-tier models configurable ([#531](https://github.com/mpilhlt/pdf-tei-editor/issues/531)) ([7ee72d3](https://github.com/mpilhlt/pdf-tei-editor/commit/7ee72d36342020c439d37eeae29f9708d4922836))


### Features

* node-scoped annotation review and "LLM Review" button in focus mode ([#530](https://github.com/mpilhlt/pdf-tei-editor/issues/530)) ([201c58b](https://github.com/mpilhlt/pdf-tei-editor/commit/201c58b1c873868768c1bc133c24d0ec29517481))

# [0.70.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.69.0...v0.70.0) (2026-10-14)


### Features

* add focus mode and on/off navigation to XML editor node navigation ([#527](https://github.com/mpilhlt/pdf-tei-editor/issues/527)) ([e4aa1fe](https://github.com/mpilhlt/pdf-tei-editor/commit/e4aa1fe18a1a6be5726a78615c5b7bd72ebf94c0))

# [0.69.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.68.0...v0.69.0) (2026-10-13)


### Bug Fixes

* **grobid:** download uncached variant schema for annotation chips ([#520](https://github.com/mpilhlt/pdf-tei-editor/issues/520)) ([6337105](https://github.com/mpilhlt/pdf-tei-editor/commit/63371051a77384f440d99d55319e2431e7e4c96c))


### Features

* Add archived flag to projects ([#521](https://github.com/mpilhlt/pdf-tei-editor/issues/521)) ([9aab3c0](https://github.com/mpilhlt/pdf-tei-editor/commit/9aab3c0bc223080364dae6185d4403474bccd79b))
* add search/replace to the document rules editor dialog ([#522](https://github.com/mpilhlt/pdf-tei-editor/issues/522)) ([f6b78f8](https://github.com/mpilhlt/pdf-tei-editor/commit/f6b78f8f8e0730186b5588b957ca66996562ba9a))
* **log-viewer:** add wildcard text filter, jump to bottom and save ([#523](https://github.com/mpilhlt/pdf-tei-editor/issues/523)) ([ed2347f](https://github.com/mpilhlt/pdf-tei-editor/commit/ed2347f4d358e3a14a1f37749873af2ddc367e45))

# [0.68.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.67.0...v0.68.0) (2026-10-09)


### Features

* Add TEI header editor plugin and compact toolbar toggle buttons ([#514](https://github.com/mpilhlt/pdf-tei-editor/issues/514)) ([1cec302](https://github.com/mpilhlt/pdf-tei-editor/commit/1cec302e2ffe527b7b2e1d1fddee2585ffab2309))
* **revision-feed:** add per-user Atom revision feed plugin ([45ae182](https://github.com/mpilhlt/pdf-tei-editor/commit/45ae182f891bdb932b229ae3d5aaa9483274a2cd))

# [0.67.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.66.0...v0.67.0) (2026-10-03)


### Features

* **backup-restore:** add backup and restore roles; implement cron-friendly backup download script ([#508](https://github.com/mpilhlt/pdf-tei-editor/issues/508)) ([4442933](https://github.com/mpilhlt/pdf-tei-editor/commit/4442933ffc3af199c839937dafb8a882f919b86b))

# [0.66.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.65.0...v0.66.0) (2026-09-29)


### Bug Fixes

* **doc-rules:** accept the reset confirm dialog in the schema-override e2e test ([d185489](https://github.com/mpilhlt/pdf-tei-editor/commit/d185489cc625499873750aa143984548815941a1))
* **doc-rules:** avoid default-branch cache key colliding with commits cache ([21cf6c8](https://github.com/mpilhlt/pdf-tei-editor/commit/21cf6c8e499c0e5170a52f9867057517a468672c))
* **doc-rules:** de-relativize same-repo links before proposing upstream ([8951be3](https://github.com/mpilhlt/pdf-tei-editor/commit/8951be35706986a41ee99c496ec8f4e237d20f88))
* **doc-rules:** fix preview-pane scroll containment and notification timing ([f5f534c](https://github.com/mpilhlt/pdf-tei-editor/commit/f5f534cebd80018b51a5f27e6bc6a56cd6d0df0a))
* **doc-rules:** honor heading-anchor/scroll position in resource editor ([fd7e0cc](https://github.com/mpilhlt/pdf-tei-editor/commit/fd7e0cc4d7b1c9638be2f402abf70e6f3851e61a))
* **doc-rules:** replace toast with a confirm dialog before proposing upstream ([c8e6737](https://github.com/mpilhlt/pdf-tei-editor/commit/c8e6737ed5c85e8f12ad34c3dcb1c1cb9ab7afb3))
* **doc-rules:** use GitHub's /edit/ route, not /new/, to propose a change ([e20b327](https://github.com/mpilhlt/pdf-tei-editor/commit/e20b327d840d3687de0baef6b82bc5e27abce4be))
* **document-rules:** fix resource editor dialog's blank Edit/Preview tabs ([62f2f61](https://github.com/mpilhlt/pdf-tei-editor/commit/62f2f61ad327e68bc9da4d84d674851bf3c0b4c3))
* **document-rules:** hide the whole "Document rules" tools category from plain users ([b00dc22](https://github.com/mpilhlt/pdf-tei-editor/commit/b00dc22009d6853f3dd61af0b17c3c50cd9aaaaa))
* **document-rules:** preserve interpretation/[@n](https://github.com/n) on rules refresh ([e173dbc](https://github.com/mpilhlt/pdf-tei-editor/commit/e173dbc2668d95f1bc69b5cee245f59389068593))
* **document-rules:** reset scroll position and honor heading-anchor fragments ([5a3dd9f](https://github.com/mpilhlt/pdf-tei-editor/commit/5a3dd9fb0eac29d3f9d58f30376d490fbea24ae8))
* **document-rules:** resolve machine refs to their entry's resource ([4ea8447](https://github.com/mpilhlt/pdf-tei-editor/commit/4ea84477dd0be0764b7737574123abf3f4e45656))
* **document-rules:** rewrite relative image/link URLs in fetched markdown ([3d9e148](https://github.com/mpilhlt/pdf-tei-editor/commit/3d9e148f9dbbb81961bf40116b267f2266ef41d1))
* **editor:** exclude <text>'s own tags from the annotator edit guard ([5de27ba](https://github.com/mpilhlt/pdf-tei-editor/commit/5de27ba84770af7ea6d1325d9b64bb83a63fae7c))
* **editor:** whitelist <text> instead of blacklisting teiHeader for annotator guard ([89e369f](https://github.com/mpilhlt/pdf-tei-editor/commit/89e369f74e53d44f261d3ec6693ee7106eff6e6c))
* **ui:** make the generic confirm/info dialog always render above other dialogs ([5d24d17](https://github.com/mpilhlt/pdf-tei-editor/commit/5d24d17cdf1dc1dd2ec4c7cdf47d800c6f33fc56))


### Features

* **doc-rules:** "Reset to original" deletes overrides and refreshes refs from upstream ([d39c709](https://github.com/mpilhlt/pdf-tei-editor/commit/d39c7093da876af498947409e286ba46783e4594))
* **doc-rules:** add "Propose change upstream" button for overrides ([af687fa](https://github.com/mpilhlt/pdf-tei-editor/commit/af687faf92d6fec0f61fadeabbb37250ce29fe7b))
* **document-rules:** decorate and make clickable the schema xml-model href ([25cfeed](https://github.com/mpilhlt/pdf-tei-editor/commit/25cfeedac3facb4263e0b02db468ba1a57f3b27d))
* **document-rules:** decorate the schemaRef fallback schema location too ([68a4b2b](https://github.com/mpilhlt/pdf-tei-editor/commit/68a4b2b24994d9cea0cff8817d9b0ab319d4c722))
* **editor:** UI-only teiHeader safeguard for pure annotators ([4b06e93](https://github.com/mpilhlt/pdf-tei-editor/commit/4b06e93368404e7a672c094821974c202d3f6228))
* **gc:** clean up the annotation-rules fetch cache on admin GC ([40f0684](https://github.com/mpilhlt/pdf-tei-editor/commit/40f0684368d609b501d3a0ac9ab2d2d503592e35))
* **grobid:** add get_schema_fragment_url() accessor ([113406c](https://github.com/mpilhlt/pdf-tei-editor/commit/113406c6e19f5d161facb06b7e3ab47b6234dcf7))
* **grobid:** embed a ref to the upstream schema-fragment source ([6b3a8c8](https://github.com/mpilhlt/pdf-tei-editor/commit/6b3a8c8eac607e230e8965e8f80effaaf5afd660))
* **grobid:** give every annotation guide entry a display label ([9a53e2d](https://github.com/mpilhlt/pdf-tei-editor/commit/9a53e2d930456f410ca55ca2ae98c2e1609cf9c7))

# [0.65.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.64.1...v0.65.0) (2026-09-26)


### Features

* **dev:** add ui-screenshot script and CLAUDE.md rules for testing and worktrees ([1d9b24c](https://github.com/mpilhlt/pdf-tei-editor/commit/1d9b24cb117b58f0f213e8c48d51b39f2eeb3f3b))
* **plugins:** admin plugin manager to enable/disable plugins at runtime ([815bbcf](https://github.com/mpilhlt/pdf-tei-editor/commit/815bbcf7d220e39b7ee8b089802c48c0b7c45ae5))
* **ui:** move prompt editor button to Inference tools menu ([10f2a3e](https://github.com/mpilhlt/pdf-tei-editor/commit/10f2a3ef3e527c8b33edb2a653a218c454c5b2c7))

## [0.64.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.64.0...v0.64.1) (2026-09-25)


### Bug Fixes

* **build:** use a free port and kill the whole server group in generate-client ([df65830](https://github.com/mpilhlt/pdf-tei-editor/commit/df658307e2eabba7a43b7e319efef9df215defab))

# [0.64.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.63.1...v0.64.0) (2026-09-25)


### Bug Fixes

* **annotation-review:** report Gemini API errors as 502 instead of an unhandled 500 ([fa3890f](https://github.com/mpilhlt/pdf-tei-editor/commit/fa3890fd29184376476b90bca40cea24e2602012))
* **annotation-review:** retry Anthropic calls without temperature, report provider errors as 502 ([e8cd93f](https://github.com/mpilhlt/pdf-tei-editor/commit/e8cd93f8478b731d3cf26ca767daf85c0f3f5c86))
* **annotation-review:** show determinate progress from the first chunk via a plan request ([5f5108b](https://github.com/mpilhlt/pdf-tei-editor/commit/5f5108b01c2d8eb555b419fd98bf659c6cd29768))
* **annotation-review:** tolerate truncated or wrapped LLM output and report unusable responses ([0c33084](https://github.com/mpilhlt/pdf-tei-editor/commit/0c33084c353f8b864f509f75728cd2e58f71f865))
* **anthropic:** allow 300s for messages and do not re-send requests after a read timeout ([71d7237](https://github.com/mpilhlt/pdf-tei-editor/commit/71d7237ea1305feb9dcd914c966869c06724a61e))
* **build:** bundle icons used in ternary .icon assignments ([0c237a9](https://github.com/mpilhlt/pdf-tei-editor/commit/0c237a9239940ee4af05dbdf01191ec5c1eefdac))
* **config-editor:** don't cache the real value for masked keys after save ([f13621d](https://github.com/mpilhlt/pdf-tei-editor/commit/f13621dfa8de788d4a5ddea3ee36d8f73fec160e)), closes [originalConfig/#modifiedConfig](https://github.com/mpilhlt/pdf-tei-editor/issues/modifiedConfig)
* **inference-settings:** make no LLM requests without a session and reset on logout ([abf6aec](https://github.com/mpilhlt/pdf-tei-editor/commit/abf6aece51f21b4795ccb95e6075f92853ed1a59))
* **llm:** treat an unquoted model-filter value as one pattern; explain why Review Annotations is disabled ([e68e5c6](https://github.com/mpilhlt/pdf-tei-editor/commit/e68e5c676a921c4310dc9849462bd1e82985e52a))
* **worktrees:** base new worktrees on local HEAD, not origin/main ([911968d](https://github.com/mpilhlt/pdf-tei-editor/commit/911968d01a7aaa677caf34306e2a9feb67690465))


### Features

* **annotation-review:** add LLM-based annotation review backend plugin ([a0f1fa4](https://github.com/mpilhlt/pdf-tei-editor/commit/a0f1fa4465271c5f34124491d5ef76e4a4469d27))
* **annotation-review:** add Tools-menu trigger and diagnostics UI ([531a8d2](https://github.com/mpilhlt/pdf-tei-editor/commit/531a8d2e980a0b480e9278fad9eb8bf398f243d9))
* **annotation-review:** ask for minimal non-overlapping snippets, log kept counts, prune stale findings after edits ([c5a0f18](https://github.com/mpilhlt/pdf-tei-editor/commit/c5a0f189d391d849376007ed46f9b4139e696675))
* **annotation-review:** confirm before reviewing and show the model in the spinner ([fa0ce8a](https://github.com/mpilhlt/pdf-tei-editor/commit/fa0ce8a44d99168fd6709f84114be0fb726310fa))
* **annotation-review:** review documents chunk by chunk with a cancellable progress widget ([e924fb0](https://github.com/mpilhlt/pdf-tei-editor/commit/e924fb0c452820bed54a9ebafbac5dda391a068d))
* **inference-settings:** add default LLM model picker plugin ([d012c76](https://github.com/mpilhlt/pdf-tei-editor/commit/d012c7639db5eb382c6fa40fb0bfa26dd7533358))
* **inference-settings:** admin-only default model, per-session choice, non-free models disabled for non-admins ([2649b7a](https://github.com/mpilhlt/pdf-tei-editor/commit/2649b7a00d488514d80b8ae6de98368f1cb0c197))
* **inference-settings:** show selected model and toast on change; filter non-chat Gemini models ([a431908](https://github.com/mpilhlt/pdf-tei-editor/commit/a431908365a8263c4b9b34b94f5835381163df23))
* **llm:** add admin-configurable model allow-list filter ([b58368f](https://github.com/mpilhlt/pdf-tei-editor/commit/b58368f8b609239bb2083ed6409df2c923cbaeb5))
* **llm:** add Anthropic Claude LLM provider plugin ([0b54f75](https://github.com/mpilhlt/pdf-tei-editor/commit/0b54f75963cd00f9d21cc173c857ab1301f5e70f))
* **llm:** add core LLM provider registry and migrate Kisski onto it ([10f8450](https://github.com/mpilhlt/pdf-tei-editor/commit/10f845002faef2b7e8c26a24d0ef11147d80929e))
* **llm:** add Google Gemini LLM provider plugin ([7bb7355](https://github.com/mpilhlt/pdf-tei-editor/commit/7bb735540ae12376a7462af3386accd2a3c2bcde))
* **llm:** admin-set default model, free-model flag, include/exclude model filters ([880c88a](https://github.com/mpilhlt/pdf-tei-editor/commit/880c88a52ad724d5fc1ea2ebd1561fae6752f6af))
* **security:** harden secret handling for .env and config.json ([fd2466a](https://github.com/mpilhlt/pdf-tei-editor/commit/fd2466af6794f56d20d89d95f812ff8aaf72db00))

## [0.63.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.63.0...v0.63.1) (2026-09-22)


### Bug Fixes

* **ci:** grant pull-requests write permission to test job ([fe38449](https://github.com/mpilhlt/pdf-tei-editor/commit/fe3844985b7cc385002c5848f6a9097b3375a3a8))

# [0.63.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.62.0...v0.63.0) (2026-09-22)


### Bug Fixes

* bump scipy floor to 1.16.0 for macOS 27 dyld compatibility ([9fa2758](https://github.com/mpilhlt/pdf-tei-editor/commit/9fa2758f4a146d45c3436491b074d0a8f8477ccd))
* **deps:** bump adm-zip to 0.6.1 to fix memory allocation DoS ([eac64f5](https://github.com/mpilhlt/pdf-tei-editor/commit/eac64f5d362e1aab830f8df9d4815138d49b5d8b)), closes [#156](https://github.com/mpilhlt/pdf-tei-editor/issues/156)
* read file_id via extract_fileref() in files_save.py ([56002f9](https://github.com/mpilhlt/pdf-tei-editor/commit/56002f9fcc6fdecc71b39bdb85a9a7b4fbd875f8))
* render clickable links in dialog messages ([cf4aff8](https://github.com/mpilhlt/pdf-tei-editor/commit/cf4aff8e97a1dd4ece7f767efe41bc8131a0e755))


### Features

* add container healthcheck to deploy and podman watchdog ([80285bd](https://github.com/mpilhlt/pdf-tei-editor/commit/80285bdc64f6035f8bdefca872988f933de49a8c))
* add editorialDecl annotation-rules integration for GROBID ([c463fb8](https://github.com/mpilhlt/pdf-tei-editor/commit/c463fb8a7f7f1e35af450ebeb3a905981406964b))
* fail fast when the GROBID Hugging Face Space is not running ([ba403cb](https://github.com/mpilhlt/pdf-tei-editor/commit/ba403cb954f0f984224d497d877973730b47ec8a))

# [0.62.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.61.0...v0.62.0) (2026-09-16)


### Bug Fixes

* include flavor in GROBID training-data cache key ([f0197cb](https://github.com/mpilhlt/pdf-tei-editor/commit/f0197cb8c47e93968b6750083581927eb52b01c1)), closes [#480](https://github.com/mpilhlt/pdf-tei-editor/issues/480)
* move PDF into selected collection before extraction and allow deleting PDF-only docs ([87aa216](https://github.com/mpilhlt/pdf-tei-editor/commit/87aa2169093a3570e9d5e8060828b68cae28bb8f)), closes [#477](https://github.com/mpilhlt/pdf-tei-editor/issues/477)
* pre-generate backend plugin sandbox client script for production ([1154718](https://github.com/mpilhlt/pdf-tei-editor/commit/115471857272611e9f398f3c902f6f7fb5bd3eea)), closes [#478](https://github.com/mpilhlt/pdf-tei-editor/issues/478)
* prevent duplicate PDF autosearch toasts for the same node ([1773f52](https://github.com/mpilhlt/pdf-tei-editor/commit/1773f5237e56e674283a0bb7cd6f1ebd2e8ef5a3))


### Features

* add generic schema URL redirect registry, fix dead grobid schema link ([8bd6fc6](https://github.com/mpilhlt/pdf-tei-editor/commit/8bd6fc6c8f00516c3c207769cbbdff8e747eb909))
* purge GROBID training-data cache during garbage collection ([b43e7f6](https://github.com/mpilhlt/pdf-tei-editor/commit/b43e7f6d530c09a3a6374500b186a3ab21936eb9))

# [0.61.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.60.1...v0.61.0) (2026-09-12)


### Features

* ignore inserted/removed linebreaks between tags in merge view diff ([aca1c61](https://github.com/mpilhlt/pdf-tei-editor/commit/aca1c6129fbd639cb85b26bed3b4bc615fff7f6d)), closes [#461](https://github.com/mpilhlt/pdf-tei-editor/issues/461)

## [0.60.1](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.60.0...v0.60.1) (2026-09-12)


### Bug Fixes

* annotation progress feedback (issue [#465](https://github.com/mpilhlt/pdf-tei-editor/issues/465)) ([270b503](https://github.com/mpilhlt/pdf-tei-editor/commit/270b503f2cde29df562d7a901fe694a119eb2a1c))

# [0.60.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.59.0...v0.60.0) (2026-09-12)


### Bug Fixes

* disable merge/diff controls on read-only documents ([292449c](https://github.com/mpilhlt/pdf-tei-editor/commit/292449c8a5b6a8b6b3c66c4a5429e33042ad3f8c)), closes [#410](https://github.com/mpilhlt/pdf-tei-editor/issues/410)
* **grobid:** enforce per-document write access on reload-feature-file ([3705b72](https://github.com/mpilhlt/pdf-tei-editor/commit/3705b724ff66ed1150743845d01fb3f6a30dbc70))
* redesign user menu with person icon and fullname header ([bb375a7](https://github.com/mpilhlt/pdf-tei-editor/commit/bb375a75aae785156cb0ab81d7a1b7b07518ca48)), closes [#403](https://github.com/mpilhlt/pdf-tei-editor/issues/403)


### Features

* add PDF-TEI favicon with dev/production color variants ([f643e96](https://github.com/mpilhlt/pdf-tei-editor/commit/f643e96e8143415cab0c255c0d162a2d314c9b3e))
* show logged-in username in browser tab title ([3779d99](https://github.com/mpilhlt/pdf-tei-editor/commit/3779d99b664237b6fcf82dd6f21196dc53b9db5e))

# [0.59.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.58.0...v0.59.0) (2026-09-12)


### Bug Fixes

* apply gold-standard marking when saving a new copy ([907b74c](https://github.com/mpilhlt/pdf-tei-editor/commit/907b74ce58b0330d10a91a4c371ca5d3df99c372)), closes [#462](https://github.com/mpilhlt/pdf-tei-editor/issues/462)
* recognize wildcard admin role in update-metadata plugin auth ([b801681](https://github.com/mpilhlt/pdf-tei-editor/commit/b801681648041a7101fbed72377d553c9f952ad8))
* **tests:** patch get_grobid_server_url at its import site in routes.py ([bc39aa9](https://github.com/mpilhlt/pdf-tei-editor/commit/bc39aa92ae3ce2556abb3c6cef2c077e556d8502))


### Features

* add prefix icons to backend plugin menu items ([ea87872](https://github.com/mpilhlt/pdf-tei-editor/commit/ea878724b1347f7dbb6b7c9ba15f59238e5950a7))
* **grobid:** add reviewer confirmation flow to reload GROBID feature file ([599d93b](https://github.com/mpilhlt/pdf-tei-editor/commit/599d93b217274b4e7b60b09d96a0a3ff54e601e3))
* ignore leading/trailing whitespace-only line diffs in merge view ([d5af677](https://github.com/mpilhlt/pdf-tei-editor/commit/d5af6775396f43c46f664a2234c762490ffd9591)), closes [#461](https://github.com/mpilhlt/pdf-tei-editor/issues/461)

# [0.58.0](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.57.4...v0.58.0) (2026-09-12)


### Bug Fixes

* **deps:** upgrade pdfjs-dist to v6.3.289 ([6787c60](https://github.com/mpilhlt/pdf-tei-editor/commit/6787c60788e27efc7b116be0621b7f931add00e0)), closes [#450](https://github.com/mpilhlt/pdf-tei-editor/issues/450) [#434](https://github.com/mpilhlt/pdf-tei-editor/issues/434)
* resolve pytest collection errors in full test suite run ([1148675](https://github.com/mpilhlt/pdf-tei-editor/commit/1148675ed8c9ecc5c9838242f7b1b3b25d5d1002))
* **tests:** stop smart-test-runner tests from mutating real git branches ([6455d57](https://github.com/mpilhlt/pdf-tei-editor/commit/6455d57bcdd55c27f36e3e6c90faee0093d400d1))


### Features

* add Collection Coverage Overview plugin ([329c8fb](https://github.com/mpilhlt/pdf-tei-editor/commit/329c8fb919e4185fa482a169f919bbb042985c1a))

## [0.57.4](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.57.3...v0.57.4) (2026-09-11)


### Bug Fixes

* **annotation:** avoid overlapping XML when tagging a partially-tagged selection ([a56ff7b](https://github.com/mpilhlt/pdf-tei-editor/commit/a56ff7bade102646fcfd3113625dc6e6b6763e0d)), closes [#443](https://github.com/mpilhlt/pdf-tei-editor/issues/443)
* **annotation:** prevent editing read-only documents in visual mode ([00ab43e](https://github.com/mpilhlt/pdf-tei-editor/commit/00ab43e91b90bf296be3fc1acf1024905b8b92a4)), closes [FiledataPlugin#saveXml](https://github.com/FiledataPlugin/issues/saveXml) [#420](https://github.com/mpilhlt/pdf-tei-editor/issues/420)
* **deps:** pin jsdom below v30 to restore Node 20 compatibility ([a01fbe4](https://github.com/mpilhlt/pdf-tei-editor/commit/a01fbe4ec4daf9c32a462c3f414b3e6456087c96))

## [0.57.3](https://github.com/mpilhlt/pdf-tei-editor/compare/v0.57.2...v0.57.3) (2026-09-10)


### Bug Fixes

* use readable colours for annotation badge palette ([e332c83](https://github.com/mpilhlt/pdf-tei-editor/commit/e332c836edc30d5ba78618e97a3d3d4e5f7343ab)), closes [#444](https://github.com/mpilhlt/pdf-tei-editor/issues/444)
