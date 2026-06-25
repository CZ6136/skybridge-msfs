#include "MonitoringUploader.h"

#include <algorithm>
#include <cctype>
#include <sstream>

namespace sky
{
    namespace
    {
        std::string TrimRightSlash(std::string value)
        {
            while (!value.empty() && value.back() == '/') value.pop_back();
            return value;
        }

        std::string JsonPair(const std::string& key, const std::string& value)
        {
            return "\"" + key + "\":\"" + LocalRecorder::JsonEscape(value) + "\"";
        }

        std::string NumberPair(const std::string& key, double value)
        {
            std::ostringstream oss;
            oss << "\"" << key << "\":" << value;
            return oss.str();
        }

        std::string BoolPair(const std::string& key, bool value)
        {
            return "\"" + key + "\":" + (value ? "true" : "false");
        }


        std::string AirportFacilityJson(const AirportRunwayCatalog& catalog)
        {
            std::ostringstream body;
            body << "{"
                 << JsonPair("icao", catalog.icao) << ","
                 << NumberPair("lat", catalog.latitude) << ","
                 << NumberPair("lon", catalog.longitude) << ","
                 << NumberPair("altitudeM", catalog.altitudeM) << ","
                 << "\"runways\":[";

            for (size_t i = 0; i < catalog.runways.size(); ++i)
            {
                const auto& runway = catalog.runways[i];
                if (i > 0) body << ",";
                body << "{"
                     << JsonPair("id", runway.id) << ","
                     << JsonPair("primaryId", runway.primaryId) << ","
                     << JsonPair("secondaryId", runway.secondaryId) << ","
                     << NumberPair("lat", runway.latitude) << ","
                     << NumberPair("lon", runway.longitude) << ","
                     << NumberPair("altitudeM", runway.altitudeM) << ","
                     << NumberPair("headingDeg", runway.headingDeg) << ","
                     << NumberPair("lengthM", runway.lengthM) << ","
                     << NumberPair("widthM", runway.widthM) << ","
                     << NumberPair("slopeDeg", runway.slopeDeg) << ","
                     << "\"surface\":" << runway.surface
                     << "}";
            }
            body << "]}";
            return body.str();
        }

        std::string CommonAircraftCode(const AircraftIdentity& identity)
        {
            std::string raw = identity.atcModel + " " + identity.atcType + " " + identity.title;
            std::string upper;
            for (char ch : raw)
            {
                if (std::isalnum(static_cast<unsigned char>(ch)))
                    upper.push_back(static_cast<char>(std::toupper(static_cast<unsigned char>(ch))));
            }

            const char* codes[] = { "B738", "B737", "B77W", "B773", "B772", "B789", "B788", "A20N", "A21N", "A320", "A321", "A319", "A333", "A332", "A359", "C172" };
            for (const char* code : codes)
            {
                if (upper.find(code) != std::string::npos)
                {
                    if (std::string(code) == "B737") return "B738";
                    if (std::string(code) == "B773") return "B77W";
                    return code;
                }
            }
            return "UNK";
        }
    }

    std::string MonitoringUploader::Endpoint(const std::string& path) const
    {
        return TrimRightSlash(ServerUrl.empty() ? "http://localhost:8787" : ServerUrl) + path;
    }

    std::vector<std::pair<std::string, std::string>> MonitoringUploader::AuthHeaders() const
    {
        std::vector<std::pair<std::string, std::string>> headers;
        if (!Token.empty())
        {
            headers.push_back({ "Authorization", "Bearer " + Token });
            headers.push_back({ "X-Session-Token", Token });
        }
        return headers;
    }

    HttpResponse MonitoringUploader::RefreshDispatches()
    {
        HttpClient http;
        return http.Get(Endpoint("/api/v1/monitoring/client/dispatches"), AuthHeaders());
    }

    HttpResponse MonitoringUploader::StartFlight(const AircraftIdentity& identity)
    {
        AircraftType = CommonAircraftCode(identity);

        std::ostringstream body;
        body << "{"
             << JsonPair("dispatchId", DispatchId) << ","
             << JsonPair("registration", Registration) << ","
             << JsonPair("aircraftRegistration", Registration) << ","
             << "\"aircraftIdentity\":{"
             << JsonPair("title", identity.title) << ","
             << JsonPair("atcType", identity.atcType) << ","
             << JsonPair("atcModel", identity.atcModel)
             << "}"
             << "}";

        HttpClient http;
        auto response = http.PostJson(Endpoint("/api/v1/monitoring/client/start"), body.str(), AuthHeaders());
        if (response.ok())
        {
            UpdateSessionFromStartResponse(response.body);
        }
        return response;
    }

    HttpResponse MonitoringUploader::UploadPosition(const FlightSample& sample)
    {
        if (SessionId.empty())
        {
            HttpResponse skipped;
            skipped.status = 0;
            skipped.error = "No monitoring session id yet.";
            return skipped;
        }

        std::ostringstream body;
        body << "{"
             << JsonPair("sessionId", SessionId) << ","
             << JsonPair("dispatchId", DispatchId) << ","
             << JsonPair("callsign", Callsign.empty() ? DispatchId : Callsign) << ","
             << JsonPair("flightNumber", FlightNumber.empty() ? (Callsign.empty() ? DispatchId : Callsign) : FlightNumber) << ","
             << JsonPair("aircraftType", AircraftType.empty() ? "UNK" : AircraftType) << ","
             << JsonPair("dep", Dep) << ","
             << JsonPair("arr", Arr) << ","
             << NumberPair("lat", sample.latitude) << ","
             << NumberPair("lon", sample.longitude) << ","
             << NumberPair("altitudeFt", sample.altitudeFt) << ","
             << NumberPair("groundSpeedKt", sample.groundSpeedKt) << ","
             << NumberPair("verticalSpeedFpm", sample.verticalSpeedFpm) << ","
             << NumberPair("headingDeg", sample.headingTrueDeg) << ","
             << BoolPair("onGround", sample.onGround) << ","
             << BoolPair("onAnyRunway", sample.onAnyRunway) << ","
             << NumberPair("gearHandlePosition", sample.gearHandlePosition) << ","
             << NumberPair("gearTotalPctExtended", sample.gearTotalPctExtended) << ","
             << JsonPair("phase", sample.phase) << ","
             << JsonPair("source", "monitoring-client")
             << "}";

        HttpClient http;
        // First update the monitoring profile/location store.
        auto monitoringResponse = http.PostJson(Endpoint("/api/v1/monitoring/client/position"), body.str(), AuthHeaders());
        // Then mirror the same position into the active-flight map used by the website's live monitor.
        auto activeResponse = http.PostJson(Endpoint("/api/v1/monitoring/client/acars-position"), body.str(), AuthHeaders());
        return activeResponse.ok() ? activeResponse : monitoringResponse;
    }

    HttpResponse MonitoringUploader::CompleteFlight(const std::filesystem::path& sessionDir, const std::optional<AirportRunwayCatalog>& landingAirportFacility)
    {
        const std::string aircraftJson = LocalRecorder::ReadTextFile(sessionDir / "aircraft.json");
        const std::string samplesJsonl = LocalRecorder::ReadTextFile(sessionDir / "samples.jsonl");
        const std::string eventsJsonl = LocalRecorder::ReadTextFile(sessionDir / "events.jsonl");
        const std::string summaryJson = LocalRecorder::ReadTextFile(sessionDir / "summary.json");

        const std::string title = ExtractJsonString(aircraftJson, "title");
        const std::string atcType = ExtractJsonString(aircraftJson, "atcType");
        const std::string atcModel = ExtractJsonString(aircraftJson, "atcModel");
        const bool engineShutdownConfirmed = JsonLooksTrue(summaryJson, "engineShutdownConfirmed");

        std::ostringstream body;
        body << "{"
             << JsonPair("sessionId", SessionId) << ","
             << JsonPair("dispatchId", DispatchId) << ","
             << JsonPair("registration", Registration) << ","
             << JsonPair("aircraftRegistration", Registration) << ","
             << "\"aircraft\":{"
             << JsonPair("title", title) << ","
             << JsonPair("atcType", atcType) << ","
             << JsonPair("atcModel", atcModel)
             << "},"
             << "\"summary\":{"
             << BoolPair("engineShutdownConfirmed", engineShutdownConfirmed)
             << "},";
        if (landingAirportFacility && !landingAirportFacility->runways.empty())
        {
            body << "\"landingAirportFacility\":" << AirportFacilityJson(*landingAirportFacility) << ",";
        }
        body << JsonPair("samplesJsonl", samplesJsonl) << ","
             << JsonPair("eventsJsonl", eventsJsonl)
             << "}";

        HttpClient http;
        return http.PostJson(Endpoint("/api/v1/monitoring/client/complete"), body.str(), AuthHeaders());
    }

    void MonitoringUploader::UpdateSessionFromStartResponse(const std::string& body)
    {
        SessionId = ExtractJsonString(body, "sessionId");
        Callsign = ExtractJsonString(body, "callsign");
        FlightNumber = ExtractJsonString(body, "flightNumber");
        Dep = ExtractJsonString(body, "dep");
        Arr = ExtractJsonString(body, "arr");
        const std::string responseType = ExtractJsonString(body, "aircraftType");
        if (!responseType.empty()) AircraftType = responseType;
    }

    std::string MonitoringUploader::ExtractJsonString(const std::string& json, const std::string& key)
    {
        const std::string quotedKey = "\"" + key + "\"";
        size_t pos = json.find(quotedKey);
        if (pos == std::string::npos) return {};
        pos = json.find(':', pos + quotedKey.size());
        if (pos == std::string::npos) return {};
        pos = json.find('"', pos + 1);
        if (pos == std::string::npos) return {};
        ++pos;

        std::string result;
        bool escape = false;
        for (; pos < json.size(); ++pos)
        {
            char ch = json[pos];
            if (escape)
            {
                switch (ch)
                {
                case 'n': result.push_back('\n'); break;
                case 'r': result.push_back('\r'); break;
                case 't': result.push_back('\t'); break;
                default: result.push_back(ch); break;
                }
                escape = false;
                continue;
            }
            if (ch == '\\') { escape = true; continue; }
            if (ch == '"') break;
            result.push_back(ch);
        }
        return result;
    }

    bool MonitoringUploader::JsonLooksTrue(const std::string& json, const std::string& key)
    {
        const std::string quotedKey = "\"" + key + "\"";
        size_t pos = json.find(quotedKey);
        if (pos == std::string::npos) return false;
        pos = json.find(':', pos + quotedKey.size());
        if (pos == std::string::npos) return false;
        std::string tail = json.substr(pos + 1, 16);
        tail.erase(std::remove_if(tail.begin(), tail.end(), [](unsigned char c) { return std::isspace(c); }), tail.end());
        return tail.rfind("true", 0) == 0;
    }
}
