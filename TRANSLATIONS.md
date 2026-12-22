# ArgonDash translations

ArgonDash uses LuCI gettext/PO catalogs.

## Languages

- English is the source language and needs no separate package.
- Russian is published as the optional `luci-i18n-argondash-ru` package.
- Other languages can be added under `po/<locale>/`; CI builds a matching translation package.

LuCI's shared interface text is translated by OpenWrt language packages. This repository covers strings owned by the theme.

## Add a translation

1. Copy the template, for example: `mkdir -p po/de && cp po/templates/luci-theme-argondash.pot po/de/argondash.po`.
2. Set the PO header language and translate each `msgid`. Preserve placeholders such as `%s`.
3. Validate with `msgfmt --check -o /dev/null po/de/argondash.po`.
4. Commit the catalog. Locale aliases are applied where required (pt_BR → pt-br, zh_Hans → zh-cn, zh_Hant → zh-tw).

Do not add an English catalog unless the source wording differs from English.

## Build and install

In an OpenWrt SDK, enable `luci-theme-argondash` and the matching `luci-i18n-argondash-<locale>`, then run:

```sh
make package/luci-theme-argondash/compile V=s
```

For prebuilt packages, download the matching locale package from the same **v1.0.5** release as the theme: `.ipk` for OpenWrt 23.05/24.10 or `.apk` for 25.12. Snapshot is not a published target.

Select the language in LuCI under **System → System → Language and Style**.
