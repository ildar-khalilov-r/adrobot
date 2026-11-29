export type Language = "en" | "ru";

const russian = {
  Language: "Язык",
  Creator: "Создание",
  Campaigns: "Кампании",
  "Dark mode": "Тёмная тема",
  "checking…": "проверка…",
  ok: "доступен",
  offline: "недоступен",
  "Backend:": "Сервер:",
  Editor: "Редактор",
  "This campaign has no streams.": "В этой кампании нет потоков.",
  "“{id}” is not a valid campaign id.": "«{id}» — некорректный ID кампании.",
  "Choose one from the campaigns list": "Выберите кампанию из списка",
  "Created campaign “{name}” (#{id}).": "Кампания «{name}» создана (#{id}).",
  Edit: "Редактировать",
  "Edit {name}": "Редактировать «{name}»",
  "View created campaigns": "Посмотреть созданные кампании",
  "New campaign": "Новая кампания",
  "Configure the campaign and its streams in Keitaro.":
    "Настройте кампанию и её потоки в Keitaro.",
  Name: "Название",
  Domain: "Домен",
  Group: "Группа",
  "Traffic source": "Источник трафика",
  "No domain options in Keitaro": "В Keitaro нет доступных доменов",
  "No group options in Keitaro": "В Keitaro нет доступных групп",
  "No traffic source options in Keitaro":
    "В Keitaro нет доступных источников трафика",
  "Creating…": "Создание…",
  "Create campaign": "Создать кампанию",
  "deleted in Keitaro": "удалена в Keitaro",
  "No campaigns on this page.": "На этой странице нет кампаний.",
  "Keitaro has no campaigns yet.": "В Keitaro пока нет кампаний.",
  "No campaigns created here yet.": "Здесь пока нет созданных кампаний.",
  "Created campaigns": "Созданные кампании",
  State: "Статус",
  Created: "Создана",
  All: "Все",
  "Created here": "Созданные здесь",
  Filter: "Фильтр",
  active: "активный",
  inactive: "неактивный",
  disabled: "отключён",
  "Loading…": "Загрузка…",
  "Step “{step}”:": "Этап «{step}»:",
  Retry: "Повторить",
  Pagination: "Страницы",
  Previous: "Назад",
  Next: "Далее",
  " of {total}": " из {total}",
  "No campaigns at offset {offset}{suffix}":
    "Нет кампаний со смещением {offset}{suffix}",
  "No rows at offset {offset}{suffix}":
    "Нет строк со смещением {offset}{suffix}",
  "Search by id or name…": "Поиск по ID или названию…",
  "No match for “{query}”": "По запросу «{query}» ничего не найдено",
  "Select…": "Выберите…",
  "Add an offer": "Добавить оффер",
  "Add an offer…": "Добавить оффер…",
  "No offers left to add": "Все доступные офферы уже добавлены",
  "Geo stream": "Геопоток",
  "Offer stream": "Поток офферов",
  "Geo code": "Код страны",
  "Redirect URL": "URL перенаправления",
  "Offers of offer stream": "Офферы потока офферов",
  "Offers of {name}": "Офферы потока «{name}»",
  "Total: {total}%": "Итого: {total}%",
  Offer: "Оффер",
  "Offer #{id}": "Оффер #{id}",
  "No offer options in Keitaro": "В Keitaro нет доступных офферов",
  Streams: "Потоки",
  "Enter a name": "Введите название",
  "Choose one": "Выберите вариант",
  "Enter a two-letter country code, e.g. US":
    "Введите двухбуквенный код страны, например US",
  "Enter an HTTP or HTTPS URL": "Введите URL с HTTP или HTTPS",
  Alias: "Алиас",
  Type: "Тип",
  "Domain ID": "ID домена",
  "Group ID": "ID группы",
  "Traffic source ID": "ID источника трафика",
  Cost: "Стоимость",
  Updated: "Обновлена",
  "Campaign details": "Сведения о кампании",
  Redirect: "Перенаправление",
  Position: "Позиция",
  Schema: "Схема",
  Filters: "Фильтры",
  Action: "Действие",
  "Stream {name}": "Поток {name}",
  "Fallback (no filter)": "Резервный поток без фильтра",
  "No filters": "Без фильтров",
  Country: "Страна",
  "Unsaved changes": "Несохранённые изменения",
  Saved: "Сохранено",
  "This stream has no offers.": "В этом потоке нет офферов.",
  "Save is disabled until this is fixed.":
    "Исправьте ошибки, чтобы сохранить изменения.",
  "Create is disabled until this is fixed.":
    "Исправьте ошибки, чтобы создать кампанию.",
  "Saving…": "Сохранение…",
  Save: "Сохранить",
  Discard: "Отменить изменения",
  "About this time": "О времени удаления",
  "Removed directly in Keitaro. Keitaro keeps no history, so this is when Adrobot first noticed it missing, not when it was removed.":
    "Оффер удалён в Keitaro. Указано время, когда Adrobot обнаружил удаление, поскольку Keitaro не хранит историю.",
  " · was pinned at {share}%": " · закреплённая доля {share}%",
  "Removed in this draft": "Удалён в этом черновике",
  "Removed in Keitaro · noticed {when}": "Удалён в Keitaro · обнаружено {when}",
  "Removed {when}": "Удалён {when}",
  "Bring back {name}": "Вернуть «{name}»",
  "Bring back": "Вернуть",
  "Remove {name} completely": "Удалить «{name}» окончательно",
  "Remove completely": "Удалить окончательно",
  "Removed offers": "Удалённые офферы",
  Removed: "Удалённые",
  "No removed offers.": "Удалённых офферов нет.",
  "You have unsaved changes. Leave without saving?":
    "Есть несохранённые изменения. Уйти без сохранения?",
  "Share of {name}": "Доля оффера «{name}»",
  "Pin {name}": "Закрепить долю оффера «{name}»",
  Pinned: "Закреплена",
  "Remove {name}": "Удалить «{name}»",
  Remove: "Удалить",
  "Share (%)": "Доля (%)",
  Pin: "Закрепление",
  "Offer no longer exists in Keitaro": "Оффер больше не существует в Keitaro",
  "A pinned share must be a whole number from 0 to {max}":
    "Закреплённая доля должна быть целым числом от 0 до {max}",
  "Pinned shares would total {total}% — at most {max}% ({left}% left)":
    "Сумма закреплённых долей составит {total}% при максимуме {max}% (осталось {left}%)",
  "Each share must be a whole number from 0 to {max}":
    "Каждая доля должна быть целым числом от 0 до {max}",
  "An offer can appear only once in a stream":
    "Оффер может встречаться в потоке только один раз",
  "Total {total}% — must be {max}%": "Сумма долей {total}%, требуется {max}%",
  "Cannot reach the Adrobot server": "Не удалось связаться с сервером Adrobot",
  "Cannot reach the server": "Не удалось связаться с сервером",
  "The server returned a non-JSON response":
    "Сервер вернул ответ не в формате JSON",
  "Keitaro is unreachable: {detail}":
    "Не удалось связаться с Keitaro: {detail}",
  "Request failed with status {status}": "Запрос завершился с кодом {status}",
  "Request failed": "Не удалось выполнить запрос",
  "Search options": "Поиск вариантов",
  Options: "Варианты",
  "Create campaign step": "Создание кампании",
  "Create geo stream step": "Создание геопотока",
  "Create offer stream step": "Создание потока офферов",
  "Read stream step": "Чтение потока",
  "Read offers step": "Чтение офферов",
  "Update stream step": "Обновление потока",
};

type Message = keyof typeof russian;
type Placeholders<Text extends string> =
  Text extends `${string}{${infer Name}}${infer Rest}`
    ? Name | Placeholders<Rest>
    : never;

export type Translate = <Key extends Message>(
  message: Key,
  ...args: Placeholders<Key> extends never
    ? []
    : [Record<Placeholders<Key>, string | number>]
) => string;

function createTranslator(language: Language): Translate {
  return (message, ...[values]) => {
    const text = language === "ru" ? russian[message] : message;
    if (values === undefined) {
      return text;
    }
    const replacements: Readonly<Record<string, string | number>> = values;
    return text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
      String(replacements[name] ?? placeholder),
    );
  };
}

export const english = createTranslator("en");
const translations = { en: english, ru: createTranslator("ru") };

export function translator(language: Language): Translate {
  return translations[language];
}

export function stateLabel(state: string, t: Translate): string {
  return state === "active" || state === "inactive" || state === "disabled"
    ? t(state)
    : state;
}
