#include "HttpClient.h"

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <Windows.h>
#include <winhttp.h>

#include <sstream>
#include <vector>

namespace sky
{
    namespace
    {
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

        std::string LastErrorText()
        {
            DWORD code = GetLastError();
            return "WinHTTP error " + std::to_string(code);
        }
    }

    HttpResponse HttpClient::Get(const std::string& url, const std::vector<std::pair<std::string, std::string>>& headers)
    {
        return Send("GET", url, {}, headers);
    }

    HttpResponse HttpClient::PostJson(const std::string& url, const std::string& json, const std::vector<std::pair<std::string, std::string>>& headers)
    {
        auto finalHeaders = headers;
        finalHeaders.push_back({ "Content-Type", "application/json; charset=utf-8" });
        return Send("POST", url, json, finalHeaders);
    }

    HttpResponse HttpClient::Send(const std::string& method, const std::string& url, const std::string& body, const std::vector<std::pair<std::string, std::string>>& headers)
    {
        HttpResponse result;

        std::wstring wideUrl = ToWide(url);
        URL_COMPONENTS parts{};
        parts.dwStructSize = sizeof(parts);
        wchar_t host[256]{};
        wchar_t path[4096]{};
        parts.lpszHostName = host;
        parts.dwHostNameLength = 256;
        parts.lpszUrlPath = path;
        parts.dwUrlPathLength = 4096;
        parts.dwSchemeLength = static_cast<DWORD>(-1);
        parts.dwExtraInfoLength = static_cast<DWORD>(-1);

        if (!WinHttpCrackUrl(wideUrl.c_str(), 0, 0, &parts))
        {
            result.error = "Invalid URL: " + url;
            return result;
        }

        std::wstring pathAndQuery(parts.lpszUrlPath, parts.dwUrlPathLength);
        if (parts.dwExtraInfoLength > 0)
        {
            pathAndQuery.append(parts.lpszExtraInfo, parts.dwExtraInfoLength);
        }

        HINTERNET session = WinHttpOpen(L"SkybridgeFlightMonitor/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
        if (!session) { result.error = LastErrorText(); return result; }

        HINTERNET connect = WinHttpConnect(session, std::wstring(parts.lpszHostName, parts.dwHostNameLength).c_str(), parts.nPort, 0);
        if (!connect) { result.error = LastErrorText(); WinHttpCloseHandle(session); return result; }

        DWORD flags = parts.nScheme == INTERNET_SCHEME_HTTPS ? WINHTTP_FLAG_SECURE : 0;
        std::wstring wideMethod = ToWide(method);
        HINTERNET request = WinHttpOpenRequest(connect, wideMethod.c_str(), pathAndQuery.c_str(), nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, flags);
        if (!request)
        {
            result.error = LastErrorText();
            WinHttpCloseHandle(connect);
            WinHttpCloseHandle(session);
            return result;
        }

        std::wstring headerBlock;
        for (const auto& [key, value] : headers)
        {
            headerBlock += ToWide(key + ": " + value + "\r\n");
        }

        BOOL sent = WinHttpSendRequest(
            request,
            headerBlock.empty() ? WINHTTP_NO_ADDITIONAL_HEADERS : headerBlock.c_str(),
            headerBlock.empty() ? 0 : static_cast<DWORD>(headerBlock.size()),
            body.empty() ? WINHTTP_NO_REQUEST_DATA : (LPVOID)body.data(),
            static_cast<DWORD>(body.size()),
            static_cast<DWORD>(body.size()),
            0);

        if (!sent || !WinHttpReceiveResponse(request, nullptr))
        {
            result.error = LastErrorText();
            WinHttpCloseHandle(request);
            WinHttpCloseHandle(connect);
            WinHttpCloseHandle(session);
            return result;
        }

        DWORD status = 0;
        DWORD statusSize = sizeof(status);
        WinHttpQueryHeaders(request, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &status, &statusSize, nullptr);
        result.status = static_cast<int>(status);

        std::string responseBody;
        for (;;)
        {
            DWORD available = 0;
            if (!WinHttpQueryDataAvailable(request, &available) || available == 0) break;
            std::string buffer(available, '\0');
            DWORD read = 0;
            if (!WinHttpReadData(request, buffer.data(), available, &read)) break;
            buffer.resize(read);
            responseBody += buffer;
        }

        result.body = responseBody;

        WinHttpCloseHandle(request);
        WinHttpCloseHandle(connect);
        WinHttpCloseHandle(session);
        return result;
    }
}
