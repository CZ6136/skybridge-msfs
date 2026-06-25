#pragma once

#include <string>
#include <vector>
#include <utility>

namespace sky
{
    struct HttpResponse
    {
        int status = 0;
        std::string body;
        std::string error;
        bool ok() const { return status >= 200 && status < 300; }
    };

    class HttpClient
    {
    public:
        HttpResponse Get(const std::string& url, const std::vector<std::pair<std::string, std::string>>& headers = {});
        HttpResponse PostJson(const std::string& url, const std::string& json, const std::vector<std::pair<std::string, std::string>>& headers = {});

    private:
        HttpResponse Send(const std::string& method, const std::string& url, const std::string& body, const std::vector<std::pair<std::string, std::string>>& headers);
    };
}
