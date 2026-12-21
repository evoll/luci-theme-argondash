# ArgonDash translations

ArgonDash is translation-ready and uses the LuCI gettext/PO format.

## Languages

- English is the source language in the templates and works without an extra package.
- Russian is currently translated and published as the optional luci-i18n-argondash-ru package.
- Other languages can be added independently. Every directory under po/ except templates/ is treated as a locale, and CI builds matching translation packages.

LuCI's shared interface text is translated by the language packages supplied by OpenWrt. The ArgonDash package covers only strings owned by this theme.

## Add a translation

1. Copy the template into a locale directory, for example:

       mkdir -p po/de
       cp po/templates/luci-theme-argondash.pot po/de/argondash.po

2. Set the PO header language to the locale directory name and translate each msgid into msgstr. Keep format placeholders such as %s unchanged.
3. Check the catalog:

       msgfmt --check -o /dev/null po/de/argondash.po

4. Add the catalog to the repository. The release workflow discovers it and builds a separate luci-i18n-argondash-<locale> package. LuCI locale aliases are used where required: pt_BR → pt-br, zh_Hans → zh-cn, and zh_Hant → zh-tw.

Do not add an English PO catalog unless English wording changes from the source strings; untranslated source strings already render in English.

## Build and install

In an OpenWrt SDK, enable luci-theme-argondash and the matching luci-i18n-argondash-<locale> package, then run:

    make package/luci-theme-argondash/compile V=s

For a prebuilt Russian module, install the .ipk matching OpenWrt 23.05/24.10 or the .apk matching OpenWrt 25.12/snapshot from the same v1.0.4 release as the theme:

    opkg install luci-i18n-argondash-ru*.ipk
    apk add --allow-untrusted luci-i18n-argondash-ru*.apk

Select the language in LuCI under **System → System → Language and Style**.
