# QuickActionFromKeyboard

Mała wtyczka do Betterbirda. Dodaje szybkie akcje na wiadomości pod jednym klawiszem, bez Ctrl ani Cmd.

Autor: ZG

## Klawisze

| Klawisz | Akcja |
| --- | --- |
| `A` | Archiwizuj |
| `S` | Przekaż do Things (albo zachowaj jako zadanie w Todoist) |
| `D` | Usuń |
| `F` | Przekaż dalej |
| `R` | Odpowiedz |
| `G` | Odpowiedz wszystkim |

Klawisze działają z listy wiadomości, z panelu podglądu i z osobnego okna wiadomości. Na liście akcja dotyczy zaznaczonych wiadomości, w podglądzie i w oknie wiadomości tej, która jest otwarta.

Jedyny wyjątek to pola tekstowe (wyszukiwarka, szybki filtr, edytor wiadomości): tam litery wpisują się normalnie. Wtyczka nie reaguje też, gdy wciśnięty jest Ctrl, Cmd, Alt lub Shift.

## Co zmienia względem Betterbirda

Betterbird ma własne skróty pod częścią tych liter. Wtyczka przy starcie najpierw je wyłącza (ustawia `disabled` na elementach `<key>` bez modyfikatorów w oknie głównym i w oknie wiadomości), a dopiero potem zaczyna nasłuchiwać klawiszy:

- `S` zwykle przełącza gwiazdkę. Z wtyczką przekazuje wiadomość do Things albo zapisuje zadanie.
- `F` zwykle przechodzi do następnej wiadomości. Z wtyczką przekazuje dalej.
- `A` archiwizuje tak samo jak wcześniej.
- `D` nie miało przypisanej akcji.
- `R` zwykle oznacza wątek jako przeczytany. Z wtyczką otwiera odpowiedź.
- `G` nie miało przypisanej akcji. Z wtyczką otwiera odpowiedź do wszystkich.

Skróty z modyfikatorami (na przykład Ctrl+F, Cmd+S) zostają bez zmian. Litery w menu obok poleceń nadal się wyświetlają, ale wbudowane skróty pod nimi nie działają, dopóki wtyczka jest włączona.

Usuwanie pod `D` działa jak klawisz Delete: wiadomość trafia do kosza, bez pytania o potwierdzenie.

## Przekaż do Things

W opcjach wtyczki (Dodatki i motywy → QuickActionFromKeyboard → Opcje) wpisz swój adres Mail to Things. Znajdziesz go w Things: Ustawienia → Things Cloud → Mail to Things. Od tej chwili `S` przekazuje zaznaczone wiadomości na ten adres, a Things robi z każdej zadanie w Skrzynce: temat wiadomości jest tytułem, treść notatką.

Wiadomość wychodzi z konta, na które przyszła, bez „Fwd:” w temacie i bez kopii w „Wysłanych”. Na chwilę pojawia się okno tworzenia wiadomości, które samo się zamyka. Po wysłaniu wtyczka pokazuje powiadomienie.

Adres można też podać przed zbudowaniem paczki, w pliku `things.local.json` obok `manifest.json` (plik jest w `.gitignore`):

```json
{ "thingsAddress": "add-to-things-…@things.email" }
```

Adres wpisany w opcjach ma pierwszeństwo przed plikiem.

## Zachowaj jako zadanie w Todoist

Gdy adres Things jest pusty, `S` wysyła polecenie `add-selected` do dodatku o identyfikatorze `betterbird-to-todoist@local`, który tworzy zadanie w Todoist z zaznaczonej wiadomości. Jeśli tego dodatku nie ma albo nie obsługuje polecenia, po naciśnięciu `S` pojawia się powiadomienie i otwierają się opcje wtyczki, a pozostałe klawisze działają normalnie.

Żeby podłączyć inny menedżer zadań, zmień identyfikator w [background.js](background.js) i dodaj w swoim dodatku nasłuch `runtime.onMessageExternal` na `{ cmd: "add-selected" }`.

## Wymagania

- Betterbird 128 lub nowszy. Sprawdzone na wersji 153.9.0esr-bb15.

## Instalacja

1. Zbuduj plik wtyczki:

   ```bash
   ./build.sh
   ```

2. W Betterbirdzie otwórz Dodatki i motywy, kliknij koło zębate i wybierz „Zainstaluj dodatek z pliku…”.
3. Wskaż `quickactionfromkeyboard.xpi`.

Wtyczka używa Experiment API, więc przy instalacji program pokaże prośbę o pełny dostęp. Cała obsługa klawiszy jest w jednym pliku: [api/implementation.js](api/implementation.js).

## Odinstalowanie

Dodatki i motywy → QuickActionFromKeyboard → Usuń. Wbudowane skróty Betterbirda wracają od razu.

## Pliki

| Plik | Rola |
| --- | --- |
| `manifest.json` | opis wtyczki |
| `background.js` | `S`: przekazuje wiadomość do Things albo do dodatku z zadaniami |
| `options.html`, `options.js` | opcje: adres Mail to Things |
| `api/schema.json` | definicja Experiment API |
| `api/implementation.js` | nasłuch klawiszy w oknach poczty i wykonanie poleceń |
| `build.sh` | pakuje wtyczkę do `quickactionfromkeyboard.xpi` |

## Licencja

[MIT](LICENSE)
