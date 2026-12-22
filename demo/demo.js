(() => {
	'use strict';

	const $ = (selector, root = document) => root.querySelector(selector);
	const state = {
		version: localStorage.getItem('argondash-demo-version') || '24.10',
		language: localStorage.getItem('argondash-demo-language') || 'ru',
		page: 'overview',
		settings: loadSettings()
	};

	const text = {
		ru: {
			loginTitle:'Вход в систему',loginIntro:'Войдите в демонстрационный интерфейс LuCI.',firmwareVersion:'Версия OpenWrt',language:'Язык',username:'Имя пользователя',password:'Пароль',login:'Войти',demoNotice:'Браузерное демо: учётные данные не проверяются, изменения не отправляются на роутер.',packages:'Пакеты',dashboard:'Дашборд',statusGroup:'Статус',systemGroup:'Система',servicesGroup:'Службы',networkGroup:'Сеть',overview:'Обзор',interfaces:'Интерфейсы',wireless:'Беспроводная сеть',system:'Система',configurator:'Настройки темы ArgonDash',logout:'Выйти',demoFooter:'Браузерная демонстрация',demoIndicator:'ДЕМО',routing:'Маршрутизация',firewall:'Межсетевой экран',logs:'Системный журнал',processes:'Процессы',channels:'Анализ каналов',monitoring:'Мониторинг',administration:'Администрирование',packageList:'Пакеты',startup:'Автозапуск',scheduler:'Планировщик',leds:'Индикаторы',backup:'Восстановление / Обновление',rebootPage:'Перезагрузка',
			health:'Состояние системы',uptime:'Время работы',load:'Средняя нагрузка',memory:'Память',storage:'Хранилище',network:'Сеть',received:'Принято',sent:'Передано',activeConnections:'Активные соединения',connected:'Подключено',disconnected:'Нет соединения',device:'Устройство',protocol:'Протокол',ipv4:'Подключение IPv4 (внешняя сеть)',ipv6:'Подключение IPv6 (внешняя сеть)',wirelessNetworks:'Беспроводная сеть',channel:'Канал',rate:'Битрейт',clients:'Подключённые клиенты',ssid:'SSID',encryption:'Шифрование',host:'Хост',address:'Адрес',actions:'Действия',restart:'Перезапустить',stop:'Остановить',edit:'Редактировать',delete:'Удалить',disconnect:'Отключить',search:'Поиск',add:'Добавить',save:'Сохранить',apply:'Применить',reset:'Сбросить',cancel:'Сброс',lan:'Сеть lan',wan:'Сеть wan',portStatus:'Состояние портов',noLink:'нет соединения',
			configTitle:'Конфигурация темы ArgonDash',configIntro:'Предпросмотр конфигуратора из последней собранной версии.',general:'Основные',mode:'Режим темы',systemMode:'Следовать системе',lightMode:'Всегда светлая',darkMode:'Всегда тёмная',wallpaper:'Источник обоев страницы входа',local:'Локальный фон',bing:'Bing',unsplash:'Unsplash',wallhaven:'Wallhaven',wallhavenTag:'ID тега Wallhaven',collection:'ID коллекции Unsplash',apiKey:'API-ключ',exactRes:'Wallhaven: точное разрешение',lightTheme:'Светлая тема',darkTheme:'Тёмная тема',primary:'Основной цвет',opacity:'Прозрачность панели',blur:'Размытие панели',sidebar:'Боковая панель и верхний баннер',topColor:'Верхний цвет градиента',bottomColor:'Нижний цвет градиента',backgrounds:'Фоновые файлы',chooseFile:'Выбрать файл',configSaved:'Демонстрационные настройки сохранены',applied:'Изменения применены в демо',demoOnly:'Все действия выполняются только в браузере. Роутер не подключён.',languagePack:'Пакеты русского языка для этой версии OpenWrt',englishBuiltIn:'English встроен в интерфейс',lastBuilt:'Загруженные сборки',
			pageNames:{overview:'Обзор',interfaces:'Интерфейсы',wireless:'Беспроводная сеть',system:'Система',configurator:'Настройки темы ArgonDash',routing:'Маршрутизация',firewall:'Межсетевой экран',logs:'Системный журнал',processes:'Процессы',channels:'Анализ каналов',monitoring:'Мониторинг',administration:'Администрирование',packages:'Пакеты',startup:'Автозапуск',scheduler:'Планировщик',leds:'Индикаторы',backup:'Восстановление / Обновление',reboot:'Перезагрузка',podkop:'Podkop',dhcp:'DHCP и DNS','network-routing':'Маршрутизация','network-firewall':'Межсетевой экран'},networkTitle:'Сетевые интерфейсы',status:'Состояние',model:'Модель',target:'Платформа',kernel:'Ядро',firmware:'Версия прошивки',packageManager:'Менеджер пакетов',packageFormat:'Формат пакета',uptimeValue:'9 дней 12 часов',running:'Работает',storageUsed:'Занято',management:'Управление',rebootButton:'Выполнить перезагрузку',loadPage:'Загрузка страницы…',gateway:'Шлюз',dns:'DNS',expires:'Истекает',connectedFor:'Подключён',lease:'До конца аренды',permanentLease:'Бессрочная аренда',networkDevice:'Порт коммутатора',protocolDhcp:'DHCP-клиент',protocolDhcp6:'DHCPv6-клиент',interfaceSettings:'Основные настройки сети',disabled:'Отключено',enabled:'Включено',modeLabel:'Режим работы',rate24:'272 Мбит/с',rate5:'759 Мбит/с'
		},
		en: {
			loginTitle:'Log in',loginIntro:'Sign in to the LuCI demo interface.',firmwareVersion:'OpenWrt version',language:'Language',username:'Username',password:'Password',login:'Log in',demoNotice:'Browser demo: credentials are not checked and changes are not sent to a router.',packages:'Packages',dashboard:'Dashboard',statusGroup:'Status',systemGroup:'System',servicesGroup:'Services',networkGroup:'Network',overview:'Overview',interfaces:'Interfaces',wireless:'Wireless',system:'System',configurator:'ArgonDash theme settings',logout:'Log out',demoFooter:'Browser demo',demoIndicator:'DEMO',routing:'Routing',firewall:'Firewall',logs:'System log',processes:'Processes',channels:'Channel analysis',monitoring:'Monitoring',administration:'Administration',packageList:'Packages',startup:'Startup',scheduler:'Scheduled tasks',leds:'LED configuration',backup:'Backup / Flash firmware',rebootPage:'Reboot',
			health:'System status',uptime:'Uptime',load:'Load average',memory:'Memory',storage:'Storage',network:'Network',received:'Received',sent:'Transmitted',activeConnections:'Active connections',connected:'Connected',disconnected:'No connection',device:'Device',protocol:'Protocol',ipv4:'IPv4 upstream',ipv6:'IPv6 upstream',wirelessNetworks:'Wireless',channel:'Channel',rate:'Bitrate',clients:'Associated stations',ssid:'SSID',encryption:'Encryption',host:'Host',address:'Address',actions:'Actions',restart:'Restart',stop:'Stop',edit:'Edit',delete:'Delete',disconnect:'Disconnect',search:'Scan',add:'Add',save:'Save',apply:'Apply',reset:'Reset',cancel:'Reset',lan:'Network lan',wan:'Network wan',portStatus:'Port status',noLink:'no link',
			configTitle:'ArgonDash theme configuration',configIntro:'Preview of the latest built configurator.',general:'General',mode:'Theme mode',systemMode:'Follow system',lightMode:'Always light',darkMode:'Always dark',wallpaper:'Login wallpaper source',local:'Local files',bing:'Bing',unsplash:'Unsplash',wallhaven:'Wallhaven',wallhavenTag:'Wallhaven tag ID',collection:'Unsplash collection ID',apiKey:'API key',exactRes:'Wallhaven: exact resolution',lightTheme:'Light theme',darkTheme:'Dark theme',primary:'Primary color',opacity:'Panel transparency',blur:'Panel blur radius',sidebar:'Sidebar and page banner',topColor:'Gradient top color',bottomColor:'Gradient bottom color',backgrounds:'Background files',chooseFile:'Choose file',configSaved:'Demo settings saved',applied:'Changes applied in the demo',demoOnly:'All actions stay in this browser. No router is connected.',languagePack:'Russian packages for this OpenWrt version',englishBuiltIn:'English is built in',lastBuilt:'Loaded builds',
			pageNames:{overview:'Overview',interfaces:'Interfaces',wireless:'Wireless',system:'System',configurator:'ArgonDash theme settings',routing:'Routing',firewall:'Firewall',logs:'System log',processes:'Processes',channels:'Channel analysis',monitoring:'Monitoring',administration:'Administration',packages:'Packages',startup:'Startup',scheduler:'Scheduled tasks',leds:'LED configuration',backup:'Backup / Flash firmware',reboot:'Reboot',podkop:'Podkop',dhcp:'DHCP and DNS','network-routing':'Routing','network-firewall':'Firewall'},networkTitle:'Interfaces',status:'Status',model:'Model',target:'Target',kernel:'Kernel',firmware:'Firmware version',packageManager:'Package manager',packageFormat:'Package format',uptimeValue:'9 days 12 hours',running:'Running',storageUsed:'Used',management:'Actions',rebootButton:'Perform reboot',loadPage:'Loading page…',gateway:'Gateway',dns:'DNS',expires:'Expires',connectedFor:'Connected',lease:'Lease expires',permanentLease:'Static lease',networkDevice:'Switch port',protocolDhcp:'DHCP client',protocolDhcp6:'DHCPv6 client',interfaceSettings:'Network settings',disabled:'Disabled',enabled:'Enabled',modeLabel:'Mode',rate24:'272 Mbit/s',rate5:'759 Mbit/s'
		}
	};

	function loadSettings() {
		try { return JSON.parse(localStorage.getItem('argondash-demo-settings') || '{}'); }
		catch (_) { return {}; }
	}

	function tr(key) { return text[state.language][key] || key; }
	function versionLabel() { return `OpenWrt ${state.version}`; }

	async function loadPackageInfo() {
		try {
			const response = await fetch('./build-info.json', { cache: 'no-store' });
			if (!response.ok) throw new Error('build info unavailable');
			return await response.json();
		} catch (_) {
			return { theme: { tag: 'v1.0.5' }, configurator: { tag: 'v1.0.5' }, language: 'ru' };
		}
	}

	function packageVersion(info) {
		const theme = info.theme?.tag || '—';
		const config = info.configurator?.tag || '—';
		return `Theme ${theme} · Config ${config}`;
	}

	function applyLanguage() {
		document.documentElement.lang = state.language;
		document.title = `EvoHome | ${tr('pageNames')[state.page] || tr('pageNames').overview} - LuCI`;
		document.querySelectorAll('[data-i18n]').forEach(node => {
			const value = tr(node.dataset.i18n);
			if (value) node.textContent = value;
		});
		if ($('#language')) $('#language').value = state.language;
		if ($('#firmware-version')) $('#firmware-version').value = state.version;
		if ($('#runtime-language')) $('#runtime-language').value = state.language;
		if ($('#selected-version')) $('#selected-version').textContent = versionLabel();
		if ($('#page-title')) $('#page-title').textContent = tr('pageNames')[state.page] || tr('pageNames').overview;
		if ($('.login-build b')) $('.login-build b').textContent = packageVersion(window.packageInfo);
		if ($('#footer-package-version')) $('#footer-package-version').textContent = packageVersion(window.packageInfo);
		if ($('#login-theme-version')) $('#login-theme-version').textContent = window.packageInfo.theme?.tag || 'v1.0.5';
	}

	function setMode() {
		const mode = state.settings.mode || 'dark';
		const dark = mode === 'dark' || (mode === 'normal' && matchMedia('(prefers-color-scheme: dark)').matches);
		document.body.classList.toggle('dark', dark);
		$('#dark-theme-css').media = dark ? 'all' : 'not all';
	}

	function titleBlock(title, subtitle = '') {
		return `<h2 class="demo-page-title">${title}</h2>${subtitle ? `<p class="demo-page-description">${subtitle}</p>` : ''}`;
	}

	function panel(title, body, extra = '') {
		return `<section class="cbi-section demo-section ${extra}"><h3>${title}</h3>${body}</section>`;
	}

	function rows(entries, extra = '') {
		return `<div class="table ${extra}">${entries.map(([label, value]) => `<div class="tr"><div class="th">${label}</div><div class="td">${value}</div></div>`).join('')}</div>`;
	}

	function interfaceBadge(name, color, address, mac = '80:AF:CA:F7:E7:B9') {
		return `<div class="ifacebadge"><span class="demo-port-icon">▣</span><span><b>${name}</b><br>${address}<br><small>MAC: ${mac}</small></span></div>`;
	}

	function tableMarkup(headers, data) {
		return `<div class="table-wrap"><table class="table"><thead><tr class="tr table-titles">${headers.map(h => `<th class="th">${h}</th>`).join('')}</tr></thead><tbody>${data.map(row => `<tr class="tr">${row.map(cell => `<td class="td">${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
	}

	function overviewPage() {
		const T = text[state.language];
		const networkCard = (title, protocol, address, gateway, dns) => `<article class="ifacebox"><div class="ifacebox-head">${title}</div><div class="ifacebox-body demo-network-card"><div><b>${T.protocol}:</b> ${protocol}</div><div><b>${T.address}:</b> ${address}</div><div><b>${T.gateway}:</b> ${gateway}</div><div><b>${T.dns}:</b> ${dns}</div><div class="demo-network-device">${interfaceBadge('wan', 'red', address)}</div></div></article>`;
		const radioCard = (name, ssid, channel, bitrate, clients) => `<article class="ifacebox"><div class="ifacebox-head">${name}</div><div class="ifacebox-body"><div><b>${state.version === '23.05' ? 'MediaTek MT7981 802.11ax/b/g/n' : 'MediaTek MT7981 802.11ax/b/g/n'}</b><br>${T.channel}: ${channel}<br>${T.rate}: ${bitrate}</div><div class="ifacebadge"><span class="demo-signal">▮▮▮</span><span><b>SSID:</b> ${ssid}<br><b>${T.mode}:</b> Master<br><b>BSSID:</b> 80:AF:CA:F7:E7:B8<br><b>${T.encryption}:</b> WPA2 PSK (CCMP)<br><b>${T.clients}:</b> ${clients}</span></div></div></article>`;
		return titleBlock(T.overview, `${versionLabel()} · LuCI · ArgonDash ${window.packageInfo.theme?.tag || 'v1.0.5'}`) +
		panel(T.health, `<div class="table demo-summary"><div class="tr"><div class="th">${T.model}</div><div class="td">Cudy WBR3000UAX v1 · MediaTek Filogic 830</div><div class="th">${T.uptime}</div><div class="td">${T.uptimeValue}</div></div><div class="tr"><div class="th">${T.load}</div><div class="td">0.18 / 0.21 / 0.20</div><div class="th">${T.memory}</div><div class="td">300 MiB / 486 MiB (61%)</div></div></div>`) +
		panel(T.storage, `<div class="table demo-storage"><div class="tr"><div class="th">${T.storage}</div><div class="td"><div class="cbi-progressbar" title="34%">14.7 MiB / 43.2 MiB (34%)</div></div></div><div class="tr"><div class="th">${state.language === 'ru' ? 'Временное хранилище' : 'Temporary storage'}</div><div class="td"><div class="cbi-progressbar" title="0%">1.65 MiB / 242.88 MiB (0%)</div></div></div></div>`) +
		panel(T.portStatus, `<div class="network-status-table demo-ports">${['lan1','lan2','lan3','lan4','wan'].map((port,index) => `<article class="ifacebox"><div class="ifacebox-head ${index===0||index===4?'active':''}">${port}</div><div class="ifacebox-body"><span class="demo-port-icon">${index===0||index===4?'🔌':'▣'}</span><span>${index===0||index===4?'1GbE':T.noLink}</span><span class="zonebadge" style="--zone-color-rgb:${index===4?'240, 144, 144':'144, 240, 144'};background-color:rgba(${index===4?'240, 144, 144':'144, 240, 144'},.16)">${index===4?T.wan:T.lan}</span><span>▲ ${index===4?'4.5 GiB':'15.8 GiB'}<br>▼ ${index===4?'38.8 GiB':'2.5 GiB'}</span></div></article>`).join('')}</div>`) +
		panel(T.network, `<div class="network-status-table demo-network-grid">${networkCard(T.ipv4,T.protocolDhcp,'192.168.101.2/24','192.168.101.1','8.8.8.8 · 8.8.4.4')}${networkCard(T.ipv6,T.protocolDhcp6,'2a00:62c0:1438:d000::1/128','fe80::1','2a01:620:f006::1:2')}</div><div class="demo-connection-row"><span>${T.activeConnections}</span><div class="cbi-progressbar" title="2%">830 / 31232 (2%)</div></div>`) +
		panel(state.language === 'ru' ? 'Активные аренды DHCP' : 'Active DHCP leases', tableMarkup([T.host,T.address,'MAC',T.lease], [['EVOPC-NB','192.168.10.111','00:D8:61:05:21:2E','7h 7m'],['NAS','192.168.10.120','90:F0:52:CD:16:4B','5h 42m']])) +
		panel(state.language === 'ru' ? 'Активные аренды DHCPv6' : 'Active DHCPv6 leases', tableMarkup([T.host,'IPv6','DUID',T.lease], [['EVOPC-NB','fd9f:524d:1de6::237/128','000101002d9c281e00d86105212e','1h 11m']])) +
		panel(T.wirelessNetworks, `<div class="network-status-table demo-network-grid">${radioCard('radio0','MyFiHome-2.4G','6 (2.437 GHz)',T.rate24,'3')}${radioCard('radio1','MyFiHome-5G','48 (5.240 GHz)',T.rate5,'4')}</div>`);
	}

	function interfacesPage() {
		const T = text[state.language];
		const rows = [
			['lan','br-lan','Static address','192.168.10.1/24','80:AF:CA:F7:E7:B8'],
			['wan','wan','DHCP client','192.168.101.2/24','80:AF:CA:F7:E7:B9'],
			['wan6','wan6','DHCPv6 client','2a00:62c0:1438:d000::1/128','80:AF:CA:F7:E7:B9']
		].map(([zone,name,proto,address,mac],i) => `<div class="tr cbi-section-table-row"><div class="td"><span class="ifacebadge"><b>${name}</b></span></div><div class="td">${proto}<br><small>${address}</small></div><div class="td">${T.connected}<br><small>RX: ${i===0?'3.78':'40.60'} GiB · TX: ${i===0?'34.85':'4.71'} GiB</small></div><div class="td"><span class="ifacebadge">${mac}</span></div><div class="td demo-row-actions"><button class="cbi-button" data-action="restart">${T.restart}</button><button class="cbi-button" data-action="stop">${T.stop}</button><button class="cbi-button cbi-button-edit" data-action="edit">${T.edit}</button><button class="cbi-button cbi-button-remove" data-action="delete">${T.delete}</button></div></div>`).join('');
		return titleBlock(T.networkTitle, `${T.interfaceSettings} · ${versionLabel()}`) + panel(T.networkTitle, `<div class="cbi-section-table"><div class="tr cbi-section-table-titles"><div class="th">${T.network}</div><div class="th">${T.protocol}</div><div class="th">${T.status}</div><div class="th">MAC</div><div class="th">${T.actions}</div></div>${rows}</div><div class="cbi-page-actions"><button class="cbi-button cbi-button-add" data-action="add">${state.language==='ru'?'Добавить новый интерфейс…':'Add new interface…'}</button></div>`);
	}

	function wirelessPage() {
		const T = text[state.language];
		const radios = [
			{ name:'radio0', model:'MediaTek MT7981 802.11ax/b/g/n', band:'MyFiHome-2.4G', channel:'6 (2.437 GHz)', rate:T.rate24, clients:3, bssid:'80:AF:CA:F7:E7:B8' },
			{ name:'radio1', model:'MediaTek MT7981 802.11ac/ax/n', band:'MyFiHome-5G', channel:'48 (5.240 GHz)', rate:T.rate5, clients:4, bssid:'82:AF:CA:F7:E7:B9' }
		];
		const cards = radios.map(r => `<article class="ifacebox demo-radio"><div class="ifacebox-head">${r.name}</div><div class="ifacebox-body"><div><b>${T.model}:</b> ${r.model}<br><b>${T.channel}:</b> ${r.channel}<br><b>${T.rate}:</b> ${r.rate}</div><div class="ifacebadge"><span class="demo-signal">▮▮▮▮</span><span><b>${T.ssid}:</b> ${r.band}<br><b>${T.modeLabel}:</b> Master<br><b>BSSID:</b> ${r.bssid}<br><b>${T.encryption}:</b> WPA2 PSK (CCMP)<br><b>${T.clients}:</b> ${r.clients}</span></div></div><div class="cbi-page-actions"><button class="cbi-button" data-action="restart">${T.restart}</button><button class="cbi-button cbi-button-action" data-action="search">${T.search}</button><button class="cbi-button cbi-button-add" data-action="add">${T.add}</button></div></article>`).join('');
		return titleBlock(T.wirelessNetworks, versionLabel()) + panel(state.language==='ru'?'Список беспроводных сетей':'Wireless network list', `<div class="network-status-table demo-network-grid">${cards}</div>`) + panel(T.clients, tableMarkup([T.network,T.host,T.address,'Signal / Noise',`${T.rate} RX / TX`,T.actions], [['MyFiHome-2.4G','EVOPC-NB','192.168.10.230','−61 / −92 dBm','135 / 108 Mbit/s',`<button class="cbi-button cbi-button-remove" data-action="disconnect">${T.disconnect}</button>`],['MyFiHome-5G','Tablet','192.168.10.125','−55 / −91 dBm','759 / 505 Mbit/s',`<button class="cbi-button cbi-button-remove" data-action="disconnect">${T.disconnect}</button>`]]));
	}

	function systemPage() {
		const T = text[state.language];
		const packageManager = state.version === '25.12' ? 'apk' : 'opkg';
		const packageFormat = state.version === '25.12' ? '.apk' : '.ipk';
		return titleBlock(T.system, `${versionLabel()} · ${T.packageManager}: ${packageManager}`) + panel(state.language==='ru'?'Свойства системы':'System properties', `<div class="cbi-map"><div class="cbi-section"><h3>${state.language==='ru'?'Основные настройки':'General settings'}</h3>${rows([[T.uptime,`${T.uptimeValue} · ${T.running}`],[T.model,'Cudy WBR3000UAX v1 / MediaTek Filogic 830'],[T.target,state.version==='25.12'?'mediatek/filogic':'mediatek/filogic'],[T.firmware,versionLabel()],[T.packageManager,packageManager],[T.packageFormat,packageFormat],['Hostname','EvoHome']])}</div><div class="cbi-section"><h3>${state.language==='ru'?'Синхронизация времени':'Time synchronization'}</h3>${rows([[state.language==='ru'?'Системное время':'Local time','2026-12-22 21:00:32'],[state.language==='ru'?'Часовой пояс':'Timezone','Europe/Moscow']])}<div class="cbi-page-actions"><button class="cbi-button cbi-button-action" data-action="sync-time">${state.language==='ru'?'Синхрон. по NTP':'Sync with NTP'}</button></div></div></div>`);
	}

	function utilityPage() {
		const T=text[state.language], title=T.pageNames[state.page]||T.pageNames.overview;
		if (state.page==='reboot') return titleBlock(title,versionLabel())+panel(title,`<div class="cbi-page-actions"><button class="cbi-button cbi-button-remove" data-action="reboot">${state.language==='ru'?'Выполнить перезагрузку':'Perform reboot'}</button></div>`);
		const rowsData = state.page==='processes' ? [['1','procd','/sbin/procd','0%'],['728','netifd','/sbin/netifd','0%'],['1034','dnsmasq','/usr/sbin/dnsmasq','0%']] : state.page==='packages' ? [['luci','LuCI web interface','Installed'],['luci-theme-argondash','ArgonDash theme','Installed'],['luci-app-argondash-config','Theme configuration','Installed']] : [['lan','br-lan','192.168.10.1/24'],['wan','eth1','192.168.101.2/24'],['wan6','eth1','2a00:62c0:1438:d000::1/128']];
		const heads=state.page==='processes'?['PID',T.processes,'Command','CPU']:state.page==='packages'?[T.packageList,T.description||'Description',T.status]:[T.network,T.device,T.address];
		return titleBlock(title,versionLabel())+panel(title,tableMarkup(heads,rowsData));
	}

	function settingInput(id, value, type = 'text', hint = '') {
		const inputClass = type === 'color' ? 'control-input color-input' : 'control-input';
		return `<div><input class="${inputClass}" id="${id}" type="${type}" value="${String(value).replaceAll('&','&amp;').replaceAll('"','&quot;')}">${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
	}

	function configPage() {
		const T = text[state.language], s = state.settings;
		const mode = s.mode || 'dark', wallpaper = s.wallpaper || 'bing';
		const select = (id, entries, value) => `<select class="control-input" id="${id}">${entries.map(([v,l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
		const section = (title, items) => panel(title, `<div class="panel-body"><div class="form-grid">${items.join('')}</div></div>`, 'config-section');
		const fields = [
			`<label for="cfg-mode">${T.mode}</label>${select('cfg-mode',[['normal',T.systemMode],['light',T.lightMode],['dark',T.darkMode]],mode)}`,
			`<label for="cfg-wallpaper">${T.wallpaper}</label>${select('cfg-wallpaper',[['none',T.local],['bing',T.bing],['unsplash',T.unsplash],['wallhaven',T.wallhaven]],wallpaper)}`,
			`<label for="cfg-tag">${T.wallhavenTag}</label>${settingInput('cfg-tag',s.tag || '')}`,
			`<label for="cfg-collection">${T.collection}</label>${settingInput('cfg-collection',s.collection || '')}`,
			`<label for="cfg-key">${T.apiKey}</label><div class="control-row"><input class="control-input" id="cfg-key" type="password" value="${String(s.key || '').replaceAll('&','&amp;').replaceAll('"','&quot;')}"><button class="button neutral small" id="show-key" type="button">◉</button></div>`,
			`<label for="cfg-exact">${T.exactRes}</label><div class="checkline"><input id="cfg-exact" type="checkbox" ${s.exact === false ? '' : 'checked'}></div>`
		];
		const color = (id, val) => settingInput(id, val, 'color');
		const colors = (prefix, title, defaults) => section(title,[
			`<label for="${prefix}-primary">${T.primary}</label>${color(`${prefix}-primary`,s[`${prefix}Primary`] || defaults[0])}`,
			`<label for="${prefix}-opacity">${T.opacity}</label>${settingInput(`${prefix}-opacity`,s[`${prefix}Opacity`] || '0.5','number')}`,
			`<label for="${prefix}-blur">${T.blur}</label>${settingInput(`${prefix}-blur`,s[`${prefix}Blur`] || '10','number')}`
		]);
		const ruPackage = window.packageInfo.language?.ru;
		const selectedRuPackage = ruPackage?.versions?.[state.version] || ruPackage;
		const languageDetails = typeof selectedRuPackage === 'object' ? `${selectedRuPackage.theme || ''}<br>${selectedRuPackage.configurator || ''}` : (selectedRuPackage || 'v1.0.5');
		return titleBlock(T.configTitle,T.configIntro) + `<div class="notice">${T.demoOnly}<br>${T.languagePack}: <b>${languageDetails}</b> · ${T.englishBuiltIn}</div>` +
		section(T.general,fields) + colors('light',T.lightTheme,['#5e72e4']) + colors('dark',T.darkTheme,['#344675']) +
		section(T.sidebar,[`<label for="cfg-top">${T.topColor}</label>${color('cfg-top',s.top || '#42424a')}`,`<label for="cfg-bottom">${T.bottomColor}</label>${color('cfg-bottom',s.bottom || '#191919')}`]) +
		panel(T.backgrounds,`<div class="panel-body"><label class="button primary" for="bg-files">${T.chooseFile}</label><input id="bg-files" type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.mp4,.webm" multiple hidden><span class="hint" id="bg-file-label"></span></div>`) +
		`<div class="config-actions"><button class="button neutral" data-action="reset-settings">${T.reset}</button><button class="button neutral" data-action="save-settings">${T.save}</button><button class="button primary" data-action="apply-settings">${T.apply}</button></div>`;
	}

	function render() {
		const pages = { overview:overviewPage, interfaces:interfacesPage, wireless:wirelessPage, system:systemPage, configurator:configPage };
		$('#content').innerHTML = (pages[state.page]||utilityPage)();
		$('#page-title').textContent = tr('pageNames')[state.page] || tr('pageNames').overview;
		$('#maincontent').dataset.page = `admin-${state.page==='overview'?'status-overview':state.page==='interfaces'?'network-network':state.page==='wireless'?'network-wireless':state.page==='configurator'?'system-argondash-config':state.page}`;
		document.querySelectorAll('[data-page]').forEach(link => link.classList.toggle('active',link.dataset.page === state.page));
		document.querySelectorAll('.slide').forEach(group => {
			const open=!!group.querySelector(`[data-page="${state.page}"]`);
			group.classList.toggle('open',open);
			group.querySelector(':scope > .slide-menu')?.classList.toggle('active',open);
			group.querySelector(':scope > .menu')?.classList.toggle('active',open);
		});
		document.body.dataset.page = $('#maincontent').dataset.page;
		applyLanguage();
		setMode();
	}

	function toast(message) {
		const node = $('#toast'); node.textContent = message; node.hidden = false;
		clearTimeout(toast.timer); toast.timer = setTimeout(() => { node.hidden = true; }, 2500);
	}

	function saveSettings() {
		const get = id => $(`#${id}`)?.value;
		state.settings = {
			mode:get('cfg-mode') || state.settings.mode || 'dark', wallpaper:get('cfg-wallpaper') || 'bing',
			tag:get('cfg-tag') || '', collection:get('cfg-collection') || '', key:get('cfg-key') || '', exact:$('#cfg-exact')?.checked ?? true,
			lightPrimary:get('light-primary') || '#5e72e4', lightOpacity:get('light-opacity') || '0.5', lightBlur:get('light-blur') || '10',
			darkPrimary:get('dark-primary') || '#344675', darkOpacity:get('dark-opacity') || '0.5', darkBlur:get('dark-blur') || '10',
			top:get('cfg-top') || '#42424a', bottom:get('cfg-bottom') || '#191919'
		};
		localStorage.setItem('argondash-demo-settings',JSON.stringify(state.settings));
	}

	function action(actionName) {
		const messages = {
			restart:state.language === 'ru' ? 'Интерфейс перезапущен в демо' : 'Interface restarted in demo',
			stop:state.language === 'ru' ? 'Интерфейс остановлен в демо' : 'Interface stopped in demo',
			edit:state.language === 'ru' ? 'Открыт демонстрационный редактор' : 'Demo editor opened',
			delete:state.language === 'ru' ? 'Удаление недоступно в демо' : 'Delete is disabled in demo',
			disconnect:state.language === 'ru' ? 'Клиент отключён в демо' : 'Client disconnected in demo',
			search:state.language === 'ru' ? 'Сканирование завершено' : 'Scan complete',
			add:state.language === 'ru' ? 'Добавление доступно только в демо' : 'Add action is demo-only',
			reboot:state.language === 'ru' ? 'Перезагрузка симулируется' : 'Reboot is simulated',
			'save-settings':tr('configSaved'),'apply-settings':tr('applied')
		};
		if (actionName === 'save-settings' || actionName === 'apply-settings') saveSettings();
		if (actionName === 'apply-settings') setMode();
		if (actionName === 'reset-settings') { state.settings = {}; localStorage.removeItem('argondash-demo-settings'); render(); toast(state.language === 'ru' ? 'Настройки сброшены' : 'Settings reset'); return; }
		if (actionName === 'logout') { $('#router-view').hidden = true; $('#login-view').hidden = false; $('#password').value = ''; return; }
		if (messages[actionName]) toast(messages[actionName]);
	}

		document.addEventListener('click', event => {
		const group = event.target.closest('.slide > .menu');
		if (group) { event.preventDefault(); const parent=group.parentElement; parent.classList.toggle('open'); parent.querySelector(':scope > .slide-menu')?.classList.toggle('active',parent.classList.contains('open')); return; }
		const nav = event.target.closest('[data-page]');
		if (nav) { event.preventDefault(); state.page = nav.dataset.page; location.hash = state.page; render(); $('#sidebar').classList.remove('open'); return; }
		const button = event.target.closest('[data-action]');
		if (button) action(button.dataset.action);
		if (event.target.closest('#show-key')) { const input = $('#cfg-key'); if (input) input.type = input.type === 'password' ? 'text' : 'password'; }
	});

	$('#login-form').addEventListener('submit', event => {
		event.preventDefault();
		state.version = $('#firmware-version').value; state.language = $('#language').value;
		localStorage.setItem('argondash-demo-version',state.version); localStorage.setItem('argondash-demo-language',state.language);
		$('#login-view').hidden = true; $('#router-view').hidden = false; state.page = 'overview'; render();
	});
	$('#language').addEventListener('change', event => {
		state.language = event.target.value;
		localStorage.setItem('argondash-demo-language',state.language);
		applyLanguage();
	});
	$('#runtime-language').addEventListener('change', event => { state.language = event.target.value; localStorage.setItem('argondash-demo-language',state.language); render(); });
	$('#content').addEventListener('change', event => {
		if (event.target.id === 'bg-files') {
			$('#bg-file-label').textContent = Array.from(event.target.files).map(file => file.name).join(', ') || '';
		}
		if (event.target.id === 'cfg-mode') { state.settings.mode = event.target.value; setMode(); }
	});
	$('#logout').addEventListener('click', () => action('logout'));
	$('#mobile-menu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
	if ($('#menu-toggle')) $('#menu-toggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

	window.packageInfo = { theme:{tag:'v1.0.5'},configurator:{tag:'v1.0.5'},language:{ru:'v1.0.5'} };
	loadPackageInfo().then(info => {
		window.packageInfo = info;
		if (!$('#router-view').hidden && state.page === 'configurator') render();
		else applyLanguage();
	});
	if (location.hash && text.ru.pageNames[location.hash.slice(1)]) state.page = location.hash.slice(1);
	applyLanguage();
})();
