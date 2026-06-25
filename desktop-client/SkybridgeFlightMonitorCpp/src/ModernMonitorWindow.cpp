#include "ModernMonitorWindow.h"

#include "LocalRecorder.h"
#include "MonitoringUploader.h"
#include "SimConnectClient.h"

#include <commctrl.h>
#include <memory>
#include <sstream>
#include <string>
#include <vector>

#pragma comment(lib, "comctl32.lib")

namespace sky
{
    namespace
    {
        constexpr int ID_SERVER = 1001;
        constexpr int ID_TOKEN = 1002;
        constexpr int ID_DISPATCH = 1003;
        constexpr int ID_REG = 1004;
        constexpr int ID_IMPORT_CLIPBOARD = 2000;
        constexpr int ID_REFRESH = 2001;
        constexpr int ID_CONNECT = 2002;
        constexpr int ID_START = 2003;
        constexpr int ID_END = 2004;
        constexpr int ID_TIMER = 3001;
        constexpr int ID_LOG = 4001;
        constexpr int ID_STATUS = 4002;

        COLORREF Purple = RGB(104, 56, 255);
        COLORREF PurpleDark = RGB(72, 32, 180);
        COLORREF TextDark = RGB(30, 24, 52);
        COLORREF Bg = RGB(248, 247, 252);
        COLORREF Panel = RGB(255, 255, 255);
        COLORREF Border = RGB(224, 216, 248);

        std::wstring ToWide(const std::string& s)
        {
            if (s.empty()) return {};
            int size = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
            std::wstring out(size, L'\0');
            MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), size);
            return out;
        }

        std::string ToUtf8(const std::wstring& s)
        {
            if (s.empty()) return {};
            int size = WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0, nullptr, nullptr);
            std::string out(size, '\0');
            WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), size, nullptr, nullptr);
            return out;
        }

        std::string TrimAscii(std::string value)
        {
            const char* whitespace = " \t\r\n";
            const size_t start = value.find_first_not_of(whitespace);
            if (start == std::string::npos) return {};
            const size_t end = value.find_last_not_of(whitespace);
            return value.substr(start, end - start + 1);
        }

        std::string JsonUnescape(const std::string& value)
        {
            std::string result;
            bool escape = false;
            for (const char ch : value)
            {
                if (escape)
                {
                    switch (ch)
                    {
                    case 'n': result.push_back('\n'); break;
                    case 'r': result.push_back('\r'); break;
                    case 't': result.push_back('\t'); break;
                    case '\\': result.push_back('\\'); break;
                    case '"': result.push_back('"'); break;
                    default: result.push_back(ch); break;
                    }
                    escape = false;
                    continue;
                }

                if (ch == '\\')
                {
                    escape = true;
                    continue;
                }

                result.push_back(ch);
            }
            return result;
        }

        std::string ExtractJsonString(const std::string& json, const std::string& key)
        {
            const std::string quotedKey = "\"" + key + "\"";
            size_t pos = json.find(quotedKey);
            if (pos == std::string::npos) return {};

            pos = json.find(':', pos + quotedKey.size());
            if (pos == std::string::npos) return {};

            pos = json.find('"', pos + 1);
            if (pos == std::string::npos) return {};
            ++pos;

            std::string raw;
            bool escape = false;
            for (; pos < json.size(); ++pos)
            {
                const char ch = json[pos];
                if (escape)
                {
                    raw.push_back('\\');
                    raw.push_back(ch);
                    escape = false;
                    continue;
                }
                if (ch == '\\')
                {
                    escape = true;
                    continue;
                }
                if (ch == '"') break;
                raw.push_back(ch);
            }
            return JsonUnescape(raw);
        }

        std::string ExtractKeyValueLine(const std::string& text, const std::string& key)
        {
            size_t pos = 0;
            while (pos <= text.size())
            {
                size_t end = text.find_first_of("\r\n", pos);
                std::string line = text.substr(pos, end == std::string::npos ? std::string::npos : end - pos);
                line = TrimAscii(line);

                const std::string prefix = key + "=";
                if (line.rfind(prefix, 0) == 0)
                {
                    return TrimAscii(line.substr(prefix.size()));
                }

                if (end == std::string::npos) break;
                pos = end + 1;
            }
            return {};
        }

        std::string ExtractLaunchValue(const std::string& text, const std::string& key)
        {
            std::string value = ExtractJsonString(text, key);
            if (!value.empty()) return value;
            return ExtractKeyValueLine(text, key);
        }

        std::string ReadClipboardUtf8(HWND hwnd)
        {
            if (!OpenClipboard(hwnd)) return {};

            std::string result;
            HANDLE unicodeData = GetClipboardData(CF_UNICODETEXT);
            if (unicodeData)
            {
                const wchar_t* text = static_cast<const wchar_t*>(GlobalLock(unicodeData));
                if (text)
                {
                    result = ToUtf8(std::wstring(text));
                    GlobalUnlock(unicodeData);
                }
            }

            if (result.empty())
            {
                HANDLE ansiData = GetClipboardData(CF_TEXT);
                if (ansiData)
                {
                    const char* text = static_cast<const char*>(GlobalLock(ansiData));
                    if (text)
                    {
                        result = std::string(text);
                        GlobalUnlock(ansiData);
                    }
                }
            }

            CloseClipboard();
            return result;
        }

        void SetEditTextUtf8(HWND edit, const std::string& value)
        {
            if (!edit) return;
            const std::wstring wide = ToWide(value);
            SetWindowTextW(edit, wide.c_str());
        }


        void SetFont(HWND window, HFONT font)
        {
            SendMessageW(window, WM_SETFONT, reinterpret_cast<WPARAM>(font), TRUE);
        }

        std::wstring GetWindowTextString(HWND window)
        {
            int len = GetWindowTextLengthW(window);
            std::wstring text(len, L'\0');
            GetWindowTextW(window, text.data(), len + 1);
            return text;
        }

        void DrawRoundRect(HDC dc, RECT rect, int radius, COLORREF fill, COLORREF outline)
        {
            HBRUSH brush = CreateSolidBrush(fill);
            HPEN pen = CreatePen(PS_SOLID, 1, outline);
            HGDIOBJ oldBrush = SelectObject(dc, brush);
            HGDIOBJ oldPen = SelectObject(dc, pen);
            RoundRect(dc, rect.left, rect.top, rect.right, rect.bottom, radius, radius);
            SelectObject(dc, oldBrush);
            SelectObject(dc, oldPen);
            DeleteObject(brush);
            DeleteObject(pen);
        }

        class AppState
        {
        public:
            HWND hwnd = nullptr;
            HWND serverEdit = nullptr;
            HWND tokenEdit = nullptr;
            HWND dispatchEdit = nullptr;
            HWND regEdit = nullptr;
            HWND logEdit = nullptr;
            HWND statusLabel = nullptr;

            HFONT titleFont = nullptr;
            HFONT normalFont = nullptr;
            HFONT smallFont = nullptr;

            SimConnectClient sim;
            MonitoringUploader uploader;
            std::unique_ptr<LocalRecorder> recorder;
            bool recording = false;
            bool lastEnginesRunning = true;
            bool hasOnGroundState = false;
            bool lastOnGround = true;
            int positionTick = 0;

            ~AppState()
            {
                if (titleFont) DeleteObject(titleFont);
                if (normalFont) DeleteObject(normalFont);
                if (smallFont) DeleteObject(smallFont);
            }

            void AppendLog(const std::wstring& line)
            {
                if (!logEdit) return;
                int len = GetWindowTextLengthW(logEdit);
                SendMessageW(logEdit, EM_SETSEL, len, len);
                std::wstring text = line + L"\r\n";
                SendMessageW(logEdit, EM_REPLACESEL, FALSE, reinterpret_cast<LPARAM>(text.c_str()));
            }

            void SetStatus(const std::wstring& text)
            {
                if (statusLabel) SetWindowTextW(statusLabel, text.c_str());
            }

            void CaptureFields()
            {
                uploader.ServerUrl = ToUtf8(GetWindowTextString(serverEdit));
                uploader.Token = ToUtf8(GetWindowTextString(tokenEdit));
                uploader.DispatchId = ToUtf8(GetWindowTextString(dispatchEdit));
                uploader.Registration = ToUtf8(GetWindowTextString(regEdit));
            }
        };

        AppState* State(HWND hwnd)
        {
            return reinterpret_cast<AppState*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
        }

        HWND CreateLabel(HWND parent, const wchar_t* text, int x, int y, int w, int h, HFONT font)
        {
            HWND hwnd = CreateWindowExW(0, L"STATIC", text, WS_CHILD | WS_VISIBLE, x, y, w, h, parent, nullptr, nullptr, nullptr);
            SetFont(hwnd, font);
            return hwnd;
        }

        HWND CreateEdit(HWND parent, int id, const wchar_t* text, int x, int y, int w, int h, HFONT font, bool password = false)
        {
            DWORD style = WS_CHILD | WS_VISIBLE | WS_TABSTOP | ES_AUTOHSCROLL;
            if (password) style |= ES_PASSWORD;
            HWND hwnd = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", text, style, x, y, w, h, parent, reinterpret_cast<HMENU>(id), nullptr, nullptr);
            SetFont(hwnd, font);
            return hwnd;
        }

        HWND CreateButton(HWND parent, int id, const wchar_t* text, int x, int y, int w, int h, HFONT font)
        {
            HWND hwnd = CreateWindowExW(0, L"BUTTON", text, WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW, x, y, w, h, parent, reinterpret_cast<HMENU>(id), nullptr, nullptr);
            SetFont(hwnd, font);
            return hwnd;
        }

        void RefreshDispatches(AppState* app)
        {
            app->CaptureFields();
            app->AppendLog(L"Refreshing dispatch list from server...");
            auto res = app->uploader.RefreshDispatches();
            if (res.ok())
            {
                app->AppendLog(L"Dispatch response:");
                app->AppendLog(ToWide(res.body.substr(0, 2000)));
            }
            else
            {
                app->AppendLog(L"Refresh failed: HTTP " + std::to_wstring(res.status) + L" " + ToWide(res.error));
                if (!res.body.empty()) app->AppendLog(ToWide(res.body));
            }
        }

        void ImportLaunchInfoFromClipboard(AppState* app)
        {
            const std::string text = ReadClipboardUtf8(app->hwnd);
            if (TrimAscii(text).empty())
            {
                app->AppendLog(L"Clipboard is empty or unavailable.");
                return;
            }

            std::string serverUrl = ExtractLaunchValue(text, "serverUrl");
            if (serverUrl.empty()) serverUrl = ExtractLaunchValue(text, "server");

            const std::string token = ExtractLaunchValue(text, "token");
            const std::string dispatchId = ExtractLaunchValue(text, "dispatchId");

            std::string registration = ExtractLaunchValue(text, "registration");
            if (registration.empty()) registration = ExtractLaunchValue(text, "aircraftRegistration");
            if (registration.empty()) registration = ExtractLaunchValue(text, "assignedAircraftRegistration");

            const std::string callsign = ExtractLaunchValue(text, "callsign");
            const std::string dep = ExtractLaunchValue(text, "dep");
            const std::string arr = ExtractLaunchValue(text, "arr");

            if (token.empty() || dispatchId.empty() || registration.empty())
            {
                app->AppendLog(L"Clipboard does not contain valid monitor launch info. Use the website button: Copy monitor login.");
                app->AppendLog(L"Required fields: token, dispatchId, registration.");
                return;
            }

            SetEditTextUtf8(app->serverEdit, serverUrl.empty() ? "http://localhost:8787" : serverUrl);
            SetEditTextUtf8(app->tokenEdit, token);
            SetEditTextUtf8(app->dispatchEdit, dispatchId);
            SetEditTextUtf8(app->regEdit, registration);

            app->CaptureFields();
            app->AppendLog(L"Imported monitor login from clipboard.");
            app->AppendLog(L"Assigned aircraft: " + ToWide(registration));
            if (!callsign.empty())
            {
                app->AppendLog(L"Dispatch: " + ToWide(callsign) + L" / " + ToWide(dep) + L" -> " + ToWide(arr));
            }
        }


        void ConnectSim(AppState* app)
        {
            if (app->sim.Connect())
            {
                app->sim.RequestAircraftIdentity();
                for (int i = 0; i < 20 && !app->sim.LatestIdentity(); ++i)
                {
                    app->sim.PollOnce();
                    Sleep(100);
                }

                auto identity = app->sim.LatestIdentity();
                if (identity)
                {
                    app->SetStatus(L"SimConnect connected");
                    app->AppendLog(L"Connected. Aircraft: " + ToWide(identity->title));
                    app->AppendLog(L"ATC TYPE: " + ToWide(identity->atcType) + L" / ATC MODEL: " + ToWide(identity->atcModel));
                }
                else
                {
                    app->SetStatus(L"Connected, waiting for aircraft data");
                    app->AppendLog(L"Connected, but aircraft identity is not available yet.");
                }
            }
            else
            {
                app->SetStatus(L"SimConnect connection failed");
                app->AppendLog(L"SimConnect connection failed. Start MSFS 2024 and load into cockpit first.");
            }
        }

        void StartFlight(AppState* app)
        {
            app->CaptureFields();
            if (app->uploader.Token.empty() || app->uploader.DispatchId.empty() || app->uploader.Registration.empty())
            {
                app->AppendLog(L"Cannot start: import monitor login info first. Token, Dispatch ID and assigned Registration are required.");
                return;
            }

            if (!app->sim.IsConnected() && !app->sim.Connect())
            {
                app->AppendLog(L"Cannot start: SimConnect is not connected.");
                return;
            }

            app->sim.RequestAircraftIdentity();
            for (int i = 0; i < 20 && !app->sim.LatestIdentity(); ++i)
            {
                app->sim.PollOnce();
                Sleep(100);
            }

            auto identity = app->sim.LatestIdentity().value_or(AircraftIdentity{ "UNKNOWN_TITLE", "UNKNOWN_ATC_TYPE", "UNKNOWN_ATC_MODEL" });
            app->recorder = std::make_unique<LocalRecorder>(identity);
            app->sim.RequestSampleLoop();

            auto res = app->uploader.StartFlight(identity);
            if (res.ok())
            {
                app->AppendLog(L"Start uploaded: HTTP " + std::to_wstring(res.status));
                if (!res.body.empty()) app->AppendLog(ToWide(res.body.substr(0, 1000)));
                if (!app->uploader.SessionId.empty()) app->AppendLog(L"Monitoring session: " + ToWide(app->uploader.SessionId));
                if (!app->uploader.Arr.empty())
                {
                    if (app->sim.RequestAirportRunways(app->uploader.Arr))
                        app->AppendLog(L"Loading destination runway geometry for " + ToWide(app->uploader.Arr) + L"...");
                    else
                        app->AppendLog(L"Unable to request destination runway geometry; touchdown-time nearest-airport lookup will retry.");
                }
            }
            else
            {
                app->AppendLog(L"Start upload failed: HTTP " + std::to_wstring(res.status));
                if (!res.error.empty()) app->AppendLog(ToWide(res.error));
                if (!res.body.empty()) app->AppendLog(ToWide(res.body.substr(0, 1000)));
            }

            app->recording = true;
            app->lastEnginesRunning = true;
            const auto initialSample = app->sim.LatestSample();
            app->hasOnGroundState = initialSample.has_value();
            app->lastOnGround = initialSample ? initialSample->onGround : true;
            app->positionTick = 0;
            SetTimer(app->hwnd, ID_TIMER, 250, nullptr);
            app->SetStatus(L"Recording flight locally");
            app->AppendLog(L"Recording directory: " + app->recorder->SessionDirectory().wstring());
        }

        void EndFlight(AppState* app)
        {
            if (!app->recording || !app->recorder)
            {
                app->AppendLog(L"No active recording session.");
                return;
            }

            KillTimer(app->hwnd, ID_TIMER);
            app->recorder->WriteSummary(!app->lastEnginesRunning);
            const auto dir = app->recorder->SessionDirectory();

            app->CaptureFields();

            if (!app->sim.LatestAirportRunwaysNearCurrentPosition(30.0))
            {
                const auto previousGeneration = app->sim.AirportRunwayCatalogGeneration();
                if (app->sim.RequestNearestAirportRunways())
                {
                    for (int i = 0; i < 40 && app->sim.AirportRunwayCatalogGeneration() == previousGeneration; ++i)
                    {
                        app->sim.PollOnce();
                        Sleep(75);
                    }
                }
            }

            auto landingAirportFacility = app->sim.LatestAirportRunways();
            if (!app->sim.LatestAirportRunwaysNearCurrentPosition(30.0))
                landingAirportFacility.reset();

            if (landingAirportFacility)
            {
                app->AppendLog(L"Using landing airport runway catalog: " + ToWide(landingAirportFacility->icao)
                    + L" (" + std::to_wstring(landingAirportFacility->runways.size()) + L" physical runways)");
            }
            else
            {
                app->AppendLog(L"No nearby simulator runway catalog was available; upload will rely on SimConnect ON ANY RUNWAY only. No server runway fallback will be used.");
            }

            auto res = app->uploader.CompleteFlight(dir, landingAirportFacility);
            if (res.ok())
            {
                app->AppendLog(L"Flight data uploaded: HTTP " + std::to_wstring(res.status));
                if (!res.body.empty()) app->AppendLog(ToWide(res.body.substr(0, 1500)));
                app->SetStatus(L"Flight ended and uploaded");
            }
            else
            {
                app->AppendLog(L"End upload failed: HTTP " + std::to_wstring(res.status));
                if (!res.error.empty()) app->AppendLog(ToWide(res.error));
                if (!res.body.empty()) app->AppendLog(ToWide(res.body.substr(0, 1500)));
                app->SetStatus(L"Flight ended locally; upload failed");
            }

            app->recording = false;
            app->recorder.reset();
        }

        void HandleTimer(AppState* app)
        {
            app->sim.PollOnce();
            auto sample = app->sim.LatestSample();
            if (!sample || !app->recorder) return;

            app->recorder->AppendSample(*sample);
            app->lastEnginesRunning = sample->enginesRunning;

            if (app->hasOnGroundState && !app->lastOnGround && sample->onGround)
            {
                if (app->sim.RequestNearestAirportRunways())
                    app->AppendLog(L"Touchdown detected; loading the nearest airport's full runway geometry...");
                else
                    app->AppendLog(L"Touchdown detected, but nearest-airport runway lookup could not be started.");
            }
            app->hasOnGroundState = true;
            app->lastOnGround = sample->onGround;

            std::wstringstream ss;
            ss << L"Phase " << ToWide(sample->phase)
               << L" | GS " << static_cast<int>(sample->groundSpeedKt)
               << L" kt | ALT " << static_cast<int>(sample->altitudeFt)
               << L" ft | VS " << static_cast<int>(sample->verticalSpeedFpm)
               << L" fpm | G " << sample->gForce;
            app->SetStatus(ss.str());

            ++app->positionTick;
            if (app->positionTick >= 8)
            {
                app->positionTick = 0;
                auto upload = app->uploader.UploadPosition(*sample);
                if (upload.status != 0 && !upload.ok())
                {
                    app->AppendLog(L"Position upload failed: HTTP " + std::to_wstring(upload.status));
                    if (!upload.body.empty()) app->AppendLog(ToWide(upload.body.substr(0, 500)));
                }
            }

            if ((sample->phase == "TAKEOFF" || sample->phase == "LANDING") &&
                sample->flapsHandleIndex <= 0 &&
                sample->flapsLeftPercent <= 0.5 &&
                sample->flapsRightPercent <= 0.5)
            {
                app->recorder->AppendEvent("FLAPS_RETRACTED_IN_TAKEOFF_OR_LANDING", "WARN", "Flaps are retracted during takeoff or landing.");
            }
        }

        LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam)
        {
            switch (msg)
            {
            case WM_CREATE:
            {
                auto* app = new AppState();
                app->hwnd = hwnd;
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(app));

                app->titleFont = CreateFontW(30, 0, 0, 0, FW_BOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
                app->normalFont = CreateFontW(18, 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
                app->smallFont = CreateFontW(15, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");

                CreateLabel(hwnd, L"Skybridge Flight Monitor / SimConnect", 32, 24, 520, 40, app->titleFont);
                CreateLabel(hwnd, L"Server", 40, 92, 120, 26, app->normalFont);
                app->serverEdit = CreateEdit(hwnd, ID_SERVER, L"http://localhost:8787", 160, 86, 370, 34, app->smallFont);

                CreateLabel(hwnd, L"Token", 560, 92, 80, 26, app->normalFont);
                app->tokenEdit = CreateEdit(hwnd, ID_TOKEN, L"", 640, 86, 610, 34, app->smallFont, true);

                CreateLabel(hwnd, L"Dispatch ID", 40, 140, 120, 26, app->normalFont);
                app->dispatchEdit = CreateEdit(hwnd, ID_DISPATCH, L"", 160, 134, 370, 34, app->smallFont);

                CreateLabel(hwnd, L"Registration", 560, 140, 120, 26, app->normalFont);
                app->regEdit = CreateEdit(hwnd, ID_REG, L"", 680, 134, 260, 34, app->smallFont);

                CreateButton(hwnd, ID_IMPORT_CLIPBOARD, L"Import Clipboard", 40, 195, 205, 42, app->normalFont);
                CreateButton(hwnd, ID_REFRESH, L"Refresh Dispatches", 260, 195, 205, 42, app->normalFont);
                CreateButton(hwnd, ID_CONNECT, L"Connect SimConnect", 480, 195, 220, 42, app->normalFont);
                CreateButton(hwnd, ID_START, L"Start Flight", 715, 195, 180, 42, app->normalFont);
                CreateButton(hwnd, ID_END, L"End & Upload", 910, 195, 180, 42, app->normalFont);

                app->statusLabel = CreateWindowExW(0, L"STATIC", L"Not connected", WS_CHILD | WS_VISIBLE, 40, 260, 1210, 34, hwnd, reinterpret_cast<HMENU>(ID_STATUS), nullptr, nullptr);
                SetFont(app->statusLabel, app->normalFont);

                app->logEdit = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"", WS_CHILD | WS_VISIBLE | WS_VSCROLL | ES_MULTILINE | ES_AUTOVSCROLL | ES_READONLY, 40, 315, 1210, 480, hwnd, reinterpret_cast<HMENU>(ID_LOG), nullptr, nullptr);
                SetFont(app->logEdit, app->smallFont);

                app->AppendLog(L"Ready. Start MSFS 2024, load into cockpit, then connect SimConnect.");
                return 0;
            }

            case WM_COMMAND:
            {
                auto* app = State(hwnd);
                if (!app) break;

                switch (LOWORD(wParam))
                {
                case ID_IMPORT_CLIPBOARD: ImportLaunchInfoFromClipboard(app); return 0;
                case ID_REFRESH: RefreshDispatches(app); return 0;
                case ID_CONNECT: ConnectSim(app); return 0;
                case ID_START: StartFlight(app); return 0;
                case ID_END: EndFlight(app); return 0;
                default: break;
                }
                break;
            }

            case WM_TIMER:
                if (wParam == ID_TIMER)
                {
                    auto* app = State(hwnd);
                    if (app) HandleTimer(app);
                    return 0;
                }
                break;

            case WM_CTLCOLORSTATIC:
            {
                HDC dc = reinterpret_cast<HDC>(wParam);
                SetTextColor(dc, TextDark);
                SetBkColor(dc, Bg);
                return reinterpret_cast<LRESULT>(GetStockObject(NULL_BRUSH));
            }

            case WM_CTLCOLOREDIT:
            {
                HDC dc = reinterpret_cast<HDC>(wParam);
                SetTextColor(dc, TextDark);
                SetBkColor(dc, RGB(255, 255, 255));
                static HBRUSH white = CreateSolidBrush(RGB(255, 255, 255));
                return reinterpret_cast<LRESULT>(white);
            }

            case WM_DRAWITEM:
            {
                auto* dis = reinterpret_cast<DRAWITEMSTRUCT*>(lParam);
                if (dis && dis->CtlType == ODT_BUTTON)
                {
                    const bool pressed = (dis->itemState & ODS_SELECTED) != 0;
                    const bool disabled = (dis->itemState & ODS_DISABLED) != 0;

                    RECT rect = dis->rcItem;
                    COLORREF fill = disabled ? RGB(190, 180, 220) : (pressed ? PurpleDark : Purple);
                    DrawRoundRect(dis->hDC, rect, 18, fill, fill);

                    wchar_t text[128]{};
                    GetWindowTextW(dis->hwndItem, text, 128);
                    SetBkMode(dis->hDC, TRANSPARENT);
                    SetTextColor(dis->hDC, RGB(255, 255, 255));

                    auto* app = State(hwnd);
                    HFONT oldFont = app ? reinterpret_cast<HFONT>(SelectObject(dis->hDC, app->normalFont)) : nullptr;
                    DrawTextW(dis->hDC, text, -1, &rect, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
                    if (oldFont) SelectObject(dis->hDC, oldFont);
                    return TRUE;
                }
                break;
            }

            case WM_PAINT:
            {
                PAINTSTRUCT ps;
                HDC dc = BeginPaint(hwnd, &ps);
                RECT client{};
                GetClientRect(hwnd, &client);

                HBRUSH bg = CreateSolidBrush(Bg);
                FillRect(dc, &client, bg);
                DeleteObject(bg);

                RECT panel1{ 24, 16, client.right - 24, 250 };
                DrawRoundRect(dc, panel1, 28, Panel, Border);

                RECT panel2{ 24, 298, client.right - 24, client.bottom - 24 };
                DrawRoundRect(dc, panel2, 28, Panel, Border);

                RECT status{ 32, 252, client.right - 32, 300 };
                DrawRoundRect(dc, status, 16, RGB(244, 241, 255), Border);

                EndPaint(hwnd, &ps);
                return 0;
            }

            case WM_DESTROY:
            {
                auto* app = State(hwnd);
                if (app)
                {
                    KillTimer(hwnd, ID_TIMER);
                    delete app;
                    SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
                }
                PostQuitMessage(0);
                return 0;
            }
            default:
                break;
            }
            return DefWindowProcW(hwnd, msg, wParam, lParam);
        }
    }

    int RunModernMonitorWindow(HINSTANCE instance, int showCommand)
    {
        INITCOMMONCONTROLSEX icc{ sizeof(INITCOMMONCONTROLSEX), ICC_STANDARD_CLASSES };
        InitCommonControlsEx(&icc);

        const wchar_t* className = L"SkybridgeFlightMonitorModernWindow";
        WNDCLASSW wc{};
        wc.lpfnWndProc = WndProc;
        wc.hInstance = instance;
        wc.lpszClassName = className;
        wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
        wc.hbrBackground = CreateSolidBrush(Bg);

        RegisterClassW(&wc);

        HWND hwnd = CreateWindowExW(
            0,
            className,
            L"Skybridge Flight Monitor / SimConnect",
            WS_OVERLAPPEDWINDOW,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            1320,
            900,
            nullptr,
            nullptr,
            instance,
            nullptr);

        if (!hwnd) return 1;

        ShowWindow(hwnd, showCommand);
        UpdateWindow(hwnd);

        MSG msg{};
        while (GetMessageW(&msg, nullptr, 0, 0))
        {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        return static_cast<int>(msg.wParam);
    }
}
