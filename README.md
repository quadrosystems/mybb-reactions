
## Лаборатория

На форумах LabX с подключённым модулем Core загружает плагин в темах.
До загрузки укажите параметры в коде Лаборатории после объявления `Rusff`
и перед `document.write`. Например, так можно разрешить одну реакцию на сообщение.

```js
Rusff.sets = Rusff.sets || {};
Rusff.sets.reactions = { limitReactionsNumber: 1 };
```

Для ручной установки остаётся доступен `ReactionsPlugin.setConfig`.
Повторная загрузка новой сборки сохраняет существующий экземпляр плагина.
Поздний вызов `setConfig` обновляет уже открытые панели.

Если на форуме LabX вручную загружается старая версия после запуска
Лаборатории, она может повторно запросить реакции при открытии темы.
Чтобы загружался только ручной скрипт, добавьте `autoLoad: false`
в `Rusff.sets.reactions` перед `document.write`. Подписка на модуль
продолжает действовать.

## Пример инициализации

```html
<script src="http://127.0.0.1:9000/index.js"></script>
<script>
ReactionsPlugin.setConfig({
  includeCategories: ['people', 'foods', 'objects', 'symbols', 'activity'],
  customEmojis: [
    {
      id: '_octocat',
      url: 'https://github.githubassets.com/images/icons/emoji/octocat.png',
    },
    {
      id: '_firefox',
      url: 'https://i.imgur.com/PlKtE6V.png',
      category: 'Browsers',
    },
    {
      id: '_chrome',
      url: 'https://i.imgur.com/bZyUbJ9.png',
      category: 'Browsers',
    },
    {
      id: '_popcat',
      url: 'https://cdn.betterttv.net/emote/5fa8f232eca18f6455c2b2e1/3x',
      category: 'Catgifs',
    },
    {
      id: '_catjam',
      url: 'https://cdn.betterttv.net/emote/5f1b0186cf6d2144653d2970/3x',
      category: 'Catgifs',
    },
  ],
});
</script>
```

На странице темы плагин обрабатывает события MyBB `pun_main_ready`, `pun_post`
и `pun_edit` автоматически. К новым сообщениям применяются те же настройки
`ReactionsPlugin.setConfig`, что и при открытии темы. Повторно вызывать
`init()` после отправки или правки сообщения не нужно.

## Описание объекта конфигурации

Все свойста объекта конфигурации опциональны.

| Name | Type | Default | Description |
| ---- | :--: | ------- | ----------- |
| `debug` | _boolean_ | false | Выводить в консоль доп. инфу для разработчика |
| `disable` | _boolean_ | false | Отключить плагин |
| `elemSelector` | _string_ | `'.post-body'` | CSS-селектор определяющий положение панели реакций внутри поста |
| `includeCategories` | _Array\<string\>_ | `['people', 'nature', 'foods', 'activity', 'places', 'objects', 'symbols', 'flags']` | Категории эмоджи которые будут отображены в пикере. Значение должно быть подмножеством дефолтного списка. |
| `customEmojis` | _Array\<Object\>_ | `[]` | Массив кастомных эмоджи. |
| `customEmojis.*.id` | _string_ | | Айдишник кастомной эмоджи. **Должен начинаться с `'_'`**. (Например: `'_popcat'`.) |
| `customEmojis.*.url` | _string_ | | Ссылка на изображение формата png или jpeg. **Изображение должно быть квадратным.** |
| `customEmojis.*.category` | _string (Optional)_ |  | Кастомная категория. Все кастомные эмоджи с одинаковой категорией будут сгрупированы в отдельные группы. (Все без указанной категории - попадут в отдельную дефолтную группу.) |
| `excludeTopicIds` | _Array\<number\> \| null_ | `null` | Отключить плагин в топиках с указанным айдишниками. Не может быть использовано одновременно с `includeTopicIds`. |
| `includeTopicIds` | _Array\<number\> \| null_ | `null` | Включить плагин только в топиках с указанным айдишниками. Не может быть использовано одновременно с `excludeTopicIds`. |
| `excludeForumIds` | _Array\<number\> \| null_ | `null` | Отключить плагин на форумах-разделах с указанным айдишниками. Не может быть использовано одновременно с `includeForumIds`. |
| `includeForumIds` | _Array\<number\> \| null_ | `null` | Включить плагин только на форумах-разделах с указанным айдишниками. Не может быть использовано одновременно с `excludeForumIds`. |
| `excludeForumCategoryIds` | _Array\<number\> \| null_ | `null` | Отключить плагин в категориях форумов с указанным айдишниками. Не может быть использовано одновременно с `includeForumCategoryIds`. |
| `includeForumCategoryIds` | _Array\<number\> \| null_ | `null` | Включить плагин только в категориях форумов с указанным айдишниками. Не может быть использовано одновременно с `excludeForumCategoryIds`. |
| `limitReactionsNumber` | _number_ | `0` | Ограничить кол-во реакций которое может оставить один пользователь. 0 - неограниченно. |


## Запуск dev-сервера

```
PORT=9000 HOST=127.0.0.1 npm run start
```
Модуль будет доступен по адресу `http://127.0.0.1:9000/index.js`.

Не рекомендую выставлять `HOST=0.0.0.0`.

## Проверка

```
npm test
```

Проверки используют установленный `emoji-mart`: дефолтные и сохранённые
«Недавно использованные» должны содержать только реакции из `includeCategories`
и текущего `customEmojis`. Если подходящих реакций нет, раздел скрывается;
сохранённая история при этом не удаляется.

`npm run test:ajax` входит в `npm test`. Он проверяет загрузку новых сообщений,
настройки форума, повторные события, замену разметки при правке и повтор
запроса после ошибки. В тесте используются имитации DOM, событий MyBB и ответов
Core. Сохранение реакций на форуме проверяется отдельно.

После `npm run build` запустите `node test/lab-reactions.browser.js` с установленными
Playwright и Chrome. Проверка открывает собранный плагин в Windows-1251, имитирует
отключение модуля в открытой теме, повторный запрос, второго участника и гостя.
Также проверяются повторная загрузка скрипта, смена настроек после отрисовки,
быстрый ответ, правка сообщения и замена плагина старой версией.


## Сборка

```
npm run build
```

Собранный модуль будет доступен в папке `dist` - `dist/index.js`.
