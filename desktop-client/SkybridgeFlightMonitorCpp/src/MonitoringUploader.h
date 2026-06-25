#pragma once

#include "HttpClient.h"
#include "LocalRecorder.h"
#include "SimConnectClient.h"

#include <filesystem>
#include <string>
#include <vector>
#include <utility>

namespace sky
{
    class MonitoringUploader
    {
    public:
        std::string ServerUrl;
        std::string Token;
        std::string DispatchId;
        std::string Registration;

        std::string SessionId;
        std::string Callsign;
        std::string FlightNumber;
        std::string AircraftType;
        std::string Dep;
        std::string Arr;

        HttpResponse RefreshDispatches();
        HttpResponse StartFlight(const AircraftIdentity& identity);
        HttpResponse UploadPosition(const FlightSample& sample);
        HttpResponse CompleteFlight(const std::filesystem::path& sessionDir, const std::optional<AirportRunwayCatalog>& landingAirportFacility);

    private:
        std::string Endpoint(const std::string& path) const;
        std::vector<std::pair<std::string, std::string>> AuthHeaders() const;
        void UpdateSessionFromStartResponse(const std::string& body);
        static std::string ExtractJsonString(const std::string& json, const std::string& key);
        static bool JsonLooksTrue(const std::string& json, const std::string& key);
    };
}
