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
			loginTitle:'Вход в систему',loginIntro:'Войдите в демонстрационный интерфейс LuCI.',firmwareVersion:'Версия OpenWrt',language:'Язык',password:'Пароль',login:'Войти',demoNotice:'Демо: пароль не проверяется, настройки не отправляются на роутер.',packages:'Пакеты',overview:'Обзор',interfaces:'Интерфейсы',wireless:'Беспроводная сеть',system:'Система',configurator:'Настройки темы',logout:'Выход',demoFooter:'Браузерная демонстрация',
			health:'Состояние системы',uptime:'Время работы',load:'Средняя нагрузка',memory:'Память',storage:'Хранилище',network:'Сеть',received:'Принято',sent:'Отправлено',activeConnections:'Активные соединения',connected:'Подключено',disconnected:'Нет соединения',device:'Устройство',protocol:'Протокол',ipv4:'Подключение IPv4 (внешняя сеть)',ipv6:'Подключение IPv6 (внешняя сеть)',wirelessNetworks:'Беспроводные сети',channel:'Канал',rate:'Битрейт',clients:'Клиенты',ssid:'SSID',encryption:'Шифрование',host:'Хост',address:'Адрес',actions:'Действия',restart:'Перезапустить',stop:'Остановить',edit:'Редактировать',delete:'Удалить',disconnect:'Отключить',search:'Поиск',add:'Добавить',save:'Сохранить',apply:'Применить',reset:'Сбросить',cancel:'Отмена',
			configTitle:'Конфигурация темы ArgonDash',configIntro:'Предпросмотр конфигуратора из последней собранной версии.',general:'Основные',mode:'Режим темы',systemMode:'Следовать системе',lightMode:'Всегда светлая',darkMode:'Всегда тёмная',wallpaper:'Источник обоев страницы входа',local:'Локальный фон',bing:'Bing',unsplash:'Unsplash',wallhaven:'Wallhaven',wallhavenTag:'ID тега Wallhaven',collection:'ID коллекции Unsplash',apiKey:'API-ключ',exactRes:'Wallhaven: точное разрешение',lightTheme:'Светлая тема',darkTheme:'Тёмная тема',primary:'Основной цвет',opacity:'Прозрачность панели',blur:'Размытие панели',sidebar:'Боковая панель и верхний баннер',topColor:'Верхний цвет градиента',bottomColor:'Нижний цвет градиента',backgrounds:'Фоновые файлы',chooseFile:'Выбрать файл',configSaved:'Демонстрационные настройки сохранены',applied:'Изменения применены в демо',demoOnly:'Все действия выполняются только в браузере. Роутер не подключён.',languagePack:'Пакеты русского языка для этой версии OpenWrt',englishBuiltIn:'English встроен в интерфейс',lastBuilt:'Загруженные сборки',
			pageNames:{overview:'Обзор',interfaces:'Интерфейсы',wireless:'Беспроводная сеть',system:'Система',configurator:'Настройки темы'},networkTitle:'Сетевые интерфейсы',status:'Состояние',model:'Модель',target:'Платформа',kernel:'Ядро',firmware:'Версия прошивки',packageManager:'Менеджер пакетов',packageFormat:'Формат пакета',uptimeValue:'9 дней 12 часов',running:'Работает',storageUsed:'Занято',management:'Управление',reboot:'Выполнить перезагрузку',loadPage:'Загрузка страницы…'
		},
		en: {
			loginTitle:'Log in',loginIntro:'Enter the LuCI demo interface.',firmwareVersion:'OpenWrt version',language:'Language',password:'Password',login:'Log in',demoNotice:'Demo only: the password is not checked and settings are not sent to a router.',packages:'Packages',overview:'Overview',interfaces:'Interfaces',wireless:'Wireless',system:'System',configurator:'Theme settings',logout:'Log out',demoFooter:'Browser demo',
			health:'System status',uptime:'Uptime',load:'Average load',memory:'Memory',storage:'Storage',network:'Network',received:'Received',sent:'Sent',activeConnections:'Active connections',connected:'Connected',disconnected:'No connection',device:'Device',protocol:'Protocol',ipv4:'IPv4 upstream',ipv6:'IPv6 upstream',wirelessNetworks:'Wireless networks',channel:'Channel',rate:'Bitrate',clients:'Clients',ssid:'SSID',encryption:'Encryption',host:'Host',address:'Address',actions:'Actions',restart:'Restart',stop:'Stop',edit:'Edit',delete:'Delete',disconnect:'Disconnect',search:'Scan',add:'Add',save:'Save',apply:'Apply',reset:'Reset',cancel:'Cancel',
			configTitle:'ArgonDash theme configuration',configIntro:'Preview of the latest built configurator.',general:'General',mode:'Theme mode',systemMode:'Follow system',lightMode:'Always light',darkMode:'Always dark',wallpaper:'Login wallpaper source',local:'Local files',bing:'Bing',unsplash:'Unsplash',wallhaven:'Wallhaven',wallhavenTag:'Wallhaven tag ID',collection:'Unsplash collection ID',apiKey:'API key',exactRes:'Wallhaven: exact resolution',lightTheme:'Light theme',darkTheme:'Dark theme',primary:'Primary color',opacity:'Panel transparency',blur:'Panel blur radius',sidebar:'Sidebar and page banner',topColor:'Gradient top color',bottomColor:'Gradient bottom color',backgrounds:'Background files',chooseFile:'Choose file',configSaved:'Demo settings saved',applied:'Changes applied in the demo',demoOnly:'All actions stay in this browser. No router is connected.',languagePack:'Russian packages for this OpenWrt version',englishBuiltIn:'English is built in',lastBuilt:'Loaded builds',
			pageNames:{overview:'Overview',interfaces:'Interfaces',wireless:'Wireless',system:'System',configurator:'Theme settings'},networkTitle:'Network interfaces',status:'Status',model:'Model',target:'Target',kernel:'Kernel',firmware:'Firmware version',packageManager:'Package manager',packageFormat:'Package format',uptimeValue:'9 days 12 hours',running:'Running',storageUsed:'Used',management:'Management',reboot:'Reboot',loadPage:'Loading page…'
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
		document.title = `ArgonDash — ${versionLabel()}`;
		document.querySelectorAll('[data-i18n]').forEach(node => {
			const value = tr(node.dataset.i18n);
			if (value) node.textContent = value;
		});
		$('#language').value = state.language;
		$('#firmware-version').value = state.version;
		$('#runtime-language').value = state.language;
		$('#selected-version').textContent = versionLabel();
		$('#page-title').textContent = tr('pageNames')[state.page];
		$('.login-footer b').textContent = packageVersion(window.packageInfo);
		$('#footer-package-version').textContent = packageVersion(window.packageInfo);
	}

	function setMode() {
		const mode = state.settings.mode || 'dark';
		const dark = mode === 'dark' || (mode === 'normal' && matchMedia('(prefers-color-scheme: dark)').matches);
		document.body.classList.toggle('dark', dark);
		$('#dark-theme-css').media = dark ? 'all' : 'not all';
	}

	function titleBlock(title, subtitle = '') {
		return `<section class="page-title-card"><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ''}</section>`;
	}

	function panel(title, body, extra = '') {
		return `<section class="panel ${extra}"><div class="panel-heading">${title}</div>${body}</section>`;
	}

	function overviewPage() {
		const T = text[state.language];
		return titleBlock(T.health, `${versionLabel()} · ArgonDash ${window.packageInfo.theme?.tag || 'v1.0.5'}`) +
		`<div class="grid stats">
			<article class="stat-card"><div class="stat-name">${T.uptime}</div><div class="stat-value">${T.uptimeValue}</div><div class="stat-foot">${T.running}</div><div class="mini-chart"></div></article>
			<article class="stat-card"><div class="stat-name">${T.load}</div><div class="stat-value">0.18 / 0.21</div><div class="stat-foot">${T.activeConnections}: 830 / 31232</div><div class="mini-chart"></div></article>
			<article class="stat-card"><div class="stat-name">${T.memory}</div><div class="stat-value">61%</div><div class="progress"><i></i></div><div class="stat-foot">300 MiB / 486 MiB</div></article>
			<article class="stat-card"><div class="stat-name">${T.storage}</div><div class="stat-value">34%</div><div class="progress"><i style="width:34%"></i></div><div class="stat-foot">14.7 MiB / 43.2 MiB</div></article>
		</div>
		<div class="grid two section-gap">
			${panel(T.ipv4, `<div class="panel-body"><b>${T.protocol}:</b> DHCP client<br><b>${T.address}:</b> 192.168.1.2/24<br><b>Gateway:</b> 192.168.1.1<br><b>DNS:</b> 1.1.1.1<br><div class="interface-row" style="padding:14px 0 0;margin-top:12px"><span class="interface-icon">⇄</span><span><b>${T.device}:</b> wan<br><small>MAC: 80:AF:CA:F7:E7:B9</small></span></div></div>`)}
			${panel(T.ipv6, `<div class="panel-body"><b>${T.protocol}:</b> DHCPv6 client<br><b>${T.address}:</b> 2001:db8::1/128<br><b>Gateway:</b> fe80::1<br><b>DNS:</b> 2606:4700:4700::1111<br><div class="interface-row" style="padding:14px 0 0;margin-top:12px"><span class="interface-icon">⇄</span><span><b>${T.device}:</b> wan<br><small>MAC: 80:AF:CA:F7:E7:B9</small></span></div></div>`)}
		</div>
		<div class="grid two section-gap">
			${panel(T.wirelessNetworks, `<div class="panel-body"><div class="radio-details"><b>MyFiHome-2.4G</b><span>radio0 · ${T.channel}: 6 (2.437 GHz)</span><span>${T.encryption}: WPA2 PSK (CCMP)</span><span>${T.clients}: 3</span></div></div>`)}
			${panel(T.network, `<div class="panel-body"><div class="stat-name">${T.received}: 15.8 GiB</div><div class="stat-name">${T.sent}: 2.5 GiB</div><div class="mini-chart"></div></div>`)}
		</div>`;
	}

	function interfacesPage() {
		const T = text[state.language];
		const rows = [
			['br-lan','Bridge: "lan"','192.168.1.1/24','Connected','success'],
			['wan','DHCP client','192.168.1.2/24','Connected','success'],
			['wan6','DHCPv6 client','2001:db8::1/128','Connected','success']
		].map(row => `<div class="interface-row"><span class="interface-icon">⇄</span><div class="interface-meta"><div class="interface-name">${row[0]}</div><div class="interface-sub">${row[1]} · ${row[2]}</div></div><span class="status">● ${T.connected}</span><div class="table-actions"><button class="button neutral small" data-action="restart">${T.restart}</button><button class="button neutral small" data-action="stop">${T.stop}</button><button class="button primary small" data-action="edit">${T.edit}</button><button class="button danger small" data-action="delete">${T.delete}</button></div></div>`).join('');
		return titleBlock(T.networkTitle) + panel(T.networkTitle, rows + `<div class="panel-body"><button class="button primary" data-action="add">${T.add}</button></div>`);
	}

	function wirelessPage() {
		const T = text[state.language];
		const radios = [
			{ name:'radio0', model:'MediaTek MT7981 802.11ax/b/g/n', band:'MyFiHome-2.4G', channel:'6 (2.437 GHz)', rate:'272 Mbit/s', clients:3 },
			{ name:'radio1', model:'MediaTek MT7981 802.11ac/ax/n', band:'MyFiHome-5G', channel:'48 (5.240 GHz)', rate:'759 Mbit/s', clients:4 }
		];
		const cards = radios.map(r => `<article class="panel radio-card"><div class="radio-head"><span class="radio-name">${r.name}</span><span class="signal">● ${T.connected}</span></div><div class="radio-details"><b>${r.model}</b><span>${T.channel}: ${r.channel}</span><span>${T.rate}: ${r.rate}</span><hr><span><b>${T.ssid}:</b> ${r.band}</span><span><b>Mode:</b> Master</span><span><b>BSSID:</b> 80:AF:CA:F7:E7:B8</span><span><b>${T.encryption}:</b> WPA2 PSK (CCMP)</span><span><b>${T.clients}:</b> ${r.clients}</span></div><div class="table-actions section-gap"><button class="button neutral small" data-action="restart">${T.restart}</button><button class="button primary small" data-action="search">${T.search}</button><button class="button primary small" data-action="add">${T.add}</button></div></article>`).join('');
		return titleBlock(T.wirelessNetworks) + `<div class="grid two">${cards}</div>` + panel(T.clients, `<div class="table-wrap"><table><thead><tr><th>${T.ssid}</th><th>${T.host}</th><th>${T.address}</th><th>${T.status}</th><th>${T.actions}</th></tr></thead><tbody><tr><td>MyFiHome-2.4G</td><td>EVOPC-NB</td><td>192.168.1.111</td><td>${T.connected}</td><td><button class="button danger small" data-action="disconnect">${T.disconnect}</button></td></tr><tr><td>MyFiHome-5G</td><td>Tablet</td><td>192.168.1.125</td><td>${T.connected}</td><td><button class="button danger small" data-action="disconnect">${T.disconnect}</button></td></tr></tbody></table></div>`, 'section-gap');
	}

	function systemPage() {
		const T = text[state.language];
		const packageManager = state.version === '25.12' ? 'apk' : 'opkg';
		const packageFormat = state.version === '25.12' ? '.apk' : '.ipk';
		return titleBlock(T.system, `${T.firmware}: ${versionLabel()}`) + `<div class="grid two">${panel(T.health, `<div class="panel-body"><div class="form-grid"><span>${T.model}</span><b>OpenWrt x86/64 (demo profile)</b><span>${T.target}</span><b>x86/64</b><span>${T.firmware}</span><b>${versionLabel()}</b><span>${T.packageManager}</span><b>${packageManager}</b><span>${T.packageFormat}</span><b>${packageFormat}</b><span>${T.uptime}</span><b>${T.uptimeValue}</b><span>Hostname</span><b>OpenWrt</b></div></div>`)}${panel(T.management, `<div class="panel-body"><p>${T.demoOnly}</p><div class="table-actions"><button class="button danger" data-action="reboot">${T.reboot}</button><button class="button neutral" data-action="logout">${T.logout}</button></div></div>`)}</div>`;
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
		$('#content').innerHTML = pages[state.page]();
		$('#page-title').textContent = tr('pageNames')[state.page];
		document.querySelectorAll('.nav-link[data-page]').forEach(link => link.classList.toggle('active',link.dataset.page === state.page));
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
		const nav = event.target.closest('.nav-link[data-page]');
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
	$('#menu-toggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

	window.packageInfo = { theme:{tag:'v1.0.5'},configurator:{tag:'v1.0.5'},language:{ru:'v1.0.5'} };
	loadPackageInfo().then(info => {
		window.packageInfo = info;
		if (!$('#router-view').hidden && state.page === 'configurator') render();
		else applyLanguage();
	});
	if (location.hash && text.ru.pageNames[location.hash.slice(1)]) state.page = location.hash.slice(1);
	applyLanguage();
})();
