# QuickActionFromKeyboard

Mała wtyczka do Betterbirda. Dodaje szybkie akcje na wiadomości pod jednym klawiszem, bez Ctrl ani Cmd.

Autor: ZG

## Klawisze

| Klawisz | Akcja |
| --- | --- |
| `A` | Archiwizuj |
| `S` | Zachowaj jako zadanie |
| `D` | Usuń |
| `F` | Przekaż dalej |
| `R` | Odpowiedz |
| `G` | Odpowiedz wszystkim |

Klawisze działają z listy wiadomości, z panelu podglądu i z osobnego okna wiadomości. Na liście akcja dotyczy zaznaczonych wiadomości, w podglądzie i w oknie wiadomości tej, która jest otwarta.

Jedyny wyjątek to pola tekstowe (wyszukiwarka, szybki filtr, edytor wiadomości): tam litery wpisują się normalnie. Wtyczka nie reaguje też, gdy wciśnięty jest Ctrl, Cmd, Alt lub Shift.

## Co zmienia względem Betterbirda

Betterbird ma własne skróty pod częścią tych liter. Wtyczka przy starcie najpierw je wyłącza (ustawia `disabled` na elementach `<key>` bez modyfikatorów w oknie głównym i w oknie wiadomości), a dopiero potem zaczyna nasłuchiwać klawiszy:

- `S` zwykle przełącza gwiazdkę. Z wtyczką zapisuje zadanie.
- `F` zwykle przechodzi do następnej wiadomości. Z wtyczką przekazuje dalej.
- `A` archiwizuje tak samo jak wcześniej.
- `D` nie miało przypisanej akcji.
- `R` zwykle oznacza wątek jako przeczytany. Z wtyczką otwiera odpowiedź.
- `G` nie miało przypisanej akcji. Z wtyczką otwiera odpowiedź do wszystkich.

Skróty z modyfikatorami (na przykład Ctrl+F, Cmd+S) zostają bez zmian. Litery w menu obok poleceń nadal się wyświetlają, ale wbudowane skróty pod nimi nie działają, dopóki wtyczka jest włączona.

Usuwanie pod `D` działa jak klawisz Delete: wiadomość trafia do kosza, bez pytania o potwierdzenie.

## Zachowaj jako zadanie

`S` nie zapisuje zadania samodzielnie. Wtyczka wysyła polecenie `add-selected` do dodatku o identyfikatorze `betterbird-to-todoist@local`, który tworzy zadanie w Todoist z zaznaczonej wiadomości. Jeśli tego dodatku nie ma albo nie obsługuje polecenia, po naciśnięciu `S` pojawia się powiadomienie z informacją, a pozostałe klawisze działają normalnie.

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
| `background.js` | przekazuje `S` do dodatku z zadaniami |
| `api/schema.json` | definicja Experiment API |
| `api/implementation.js` | nasłuch klawiszy w oknach poczty i wykonanie poleceń |
| `build.sh` | pakuje wtyczkę do `quickactionfromkeyboard.xpi` |

## Licencja

[MIT](LICENSE)
