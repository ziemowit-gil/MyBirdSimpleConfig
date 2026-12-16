<p align="center"><img src="assets/logo.svg" alt="MyBirdSimpleConfig: konfiguracja Betterbirda by ZG" width="660"></p>

# MyBirdSimpleConfig

Konfiguracja Betterbirda by ZG: zestaw małych wtyczek, które razem robią z Betterbirda prosty, wygodny program pocztowy.

Sprawdzone na Betterbirdzie 153.9.0esr-bb15 (macOS).

## Skąd to się wzięło

Repozytorium i całe to spektrum modyfikacji powstało w 3 godziny, w JavaScripcie, jako odpowiedź na brak sensownej i szybkiej alternatywy dla psującego się od dłuższego czasu eM Client.

Zdecydowałem się dostosować Betterbirda (ale na Thunderbirdzie też działa) do mojego dotychczasowego stylu pracy z eM Client i przy okazji trochę go do niego upodobnić.

Pakiet napisałem sam dla siebie, w ucieczce przed subskrypcjami. Postanowiłem wykorzystać otwarty kod i zbudować zestaw wtyczek. To zwykłe wtyczki w formacie `*.xpi`, instalowane i usuwane jak każdy inny dodatek. Jednak wcześniej musisz je skompilować skryptem **build.sh**. Na tym chyba zakończyła się przygoda z szukaniem klienta pocztowego wolnego od... subskrypcji co miesiąc.

Zostawiam, jak jest: to mały projekt napisany w kilka godzin. U mnie działa, u Ciebie też pewnie będzie, ale gwarancji nie ma.

## Wtyczki

| Wtyczka | Wersja | Co robi | Źródła | Osobne repozytorium |
| --- | --- | --- | --- | --- |
| SearchListView | 1.1.0 | Wyniki wyszukiwania otwierają się od razu jako zwykła lista wiadomości, bez widoku fasetowego. Zapisane filtry wyszukiwania: pasek kryteriów, przypięte pigułki, skróty Ctrl+Alt+1…9, eksport i import JSON. | [SearchListView/](SearchListView/) | [ziemowit-gil/SearchListView](https://github.com/ziemowit-gil/SearchListView) |
| QuickActionFromKeyboard | 1.3.0 | Akcje na wiadomości pod jednym klawiszem: A, S, D, F, R, G. `S` przekazuje wiadomość do Things (Mail to Things). | [QuickActionFromKeyboard/](QuickActionFromKeyboard/) | brak, tylko tutaj |
| Wygląd eM Client | 3.7.0 | Układ i wygląd podobny do eM Client, panel historii korespondencji z osobą, otwieranie w oknach zamiast kart, wysyłanie bez okna postępu (sam komunikat „Wysłano” albo „Wystąpił błąd”), załączniki nad treścią wiadomości jako kafelki. | [emclient-look/](emclient-look/) | brak, tylko tutaj |
| eM Client: motywy i ikony | 1.0.0 | Jasny i ciemny motyw oraz cienkie ikony Fluent. | [emclient-look/theme/](emclient-look/theme/), [emclient-look/theme-plus/](emclient-look/theme-plus/) | brak, tylko tutaj |
| Betterbird to Todoist | 1.1.1 | Dodaje zaznaczone wiadomości jako zadania w Todoist. | [betterbird-to-todoist/](betterbird-to-todoist/) | brak, tylko tutaj |
| Pokaż wszystkie nieprzeczytane | 2.3.1 | Skrzynka „Nieprzeczytane” zbierająca nieprzeczytane wiadomości ze wszystkich kont. | [pokaz-nieprzeczytane/](pokaz-nieprzeczytane/) | brak, tylko tutaj |
| FEER: Poczta i chmura | 1.2.1 | Konto pocztowe, kontakty (CardDAV), kalendarze (CalDAV) i duże załączniki (WebDAV) z chmury FEER. Przydatna tylko w Fundacji FEER. | [poczta-chmura/](poczta-chmura/) | brak, tylko tutaj |

SearchListView i QuickActionFromKeyboard mają własne pliki README z opisem działania.

## Klawisze

| Klawisz | Akcja | Wtyczka |
| --- | --- | --- |
| `A` | Archiwizuj | QuickActionFromKeyboard |
| `S` | Przekaż do Things; bez adresu Things: zachowaj jako zadanie w Todoist | QuickActionFromKeyboard (+ Betterbird to Todoist) |
| `D` | Usuń | QuickActionFromKeyboard |
| `F` | Przekaż dalej | QuickActionFromKeyboard |
| `R` | Odpowiedz | QuickActionFromKeyboard |
| `G` | Odpowiedz wszystkim | QuickActionFromKeyboard |
| `Enter` | Otwórz wiadomość w osobnym oknie | Wygląd eM Client |
| Pojedyncze kliknięcie | Otwórz wiadomość w osobnym oknie, gdy panel podglądu jest ukryty | Wygląd eM Client |
| `Ctrl+Shift+Y` | Dodaj zaznaczone wiadomości do Todoist | Betterbird to Todoist |
| `Ctrl+Shift+H` | Pokaż lub ukryj historię korespondencji z osobą | Wygląd eM Client |
| `Ctrl+F`, `Ctrl+Q`, `Ctrl+U`, `F9` | Przekaż, oznacz jako przeczytane, oznacz jako nieprzeczytane, pobierz pocztę | Wygląd eM Client |

Klawisze `A`, `S`, `D`, `F` działają bez Ctrl i Cmd, tylko gdy fokus jest na wiadomości, a nie w polu tekstowym.

## Ustawienia Betterbirda zmieniane przez wtyczki

| Ustawienie | Wartość | Skutek | Wtyczka |
| --- | --- | --- | --- |
| `gloda.show_as_list_by_default` | `true` | Wyszukiwanie otwiera listę wiadomości zamiast widoku fasetowego. | SearchListView |
| `mail.server.*.spamLevel` | `0` | Filtr niechcianej poczty wyłączony na wszystkich kontach. | Wygląd eM Client |
| `mail.openMessageBehavior` | `0` lub `2` | Podwójne kliknięcie otwiera wiadomość w oknie albo w karcie, zależnie od opcji. | Wygląd eM Client |
| `mail.tabs.loadInBackground` | `false` | Nowa karta od razu przechodzi na pierwszy plan. | Wygląd eM Client |
| `mail.uidensity` | `0`, `1` lub `2` | Gęstość interfejsu, zależnie od opcji. | Wygląd eM Client |
| `mailnews.attachments.display.top`, `mailnews.attachments.display.start_expanded` | `true` | Załączniki nad treścią wiadomości, lista od razu rozwinięta. | Wygląd eM Client |

Wygląd eM Client zmienia też inne ustawienia wyglądu. Pełna lista jest na stronie opcji wtyczki, a przycisk „Przywróć” na tej stronie je cofa.

## Budowanie i instalacja

1. Zbuduj wszystkie paczki do folderu `dist/`:

   ```bash
   ./build.sh
   ```

2. W Betterbirdzie otwórz Dodatki i motywy, kliknij koło zębate i wybierz „Zainstaluj dodatek z pliku…”.
3. Wskaż wybrane pliki `.xpi` z folderu `dist/`.

Większość wtyczek używa Experiment API, więc przy instalacji program pokaże prośbę o pełny dostęp.

Betterbird to Todoist wymaga wpisania własnego tokenu API Todoist w opcjach dodatku. Token jest przechowywany tylko w profilu Betterbirda, nie ma go w tym repozytorium.

## Licencje

Kod wtyczek: [MIT](LICENSE). Ikony w `emclient-look/icons` i `poczta-chmura` pochodzą z Fluent UI System Icons (Microsoft, MIT), szczegóły w plikach `LICENSE.txt` i `ICON-LICENSE.txt` obok ikon.
