#pragma once

#include "SimConnectClient.h"

#include <filesystem>
#include <fstream>
#include <string>

namespace sky
{
    class LocalRecorder
    {
    public:
        explicit LocalRecorder(const AircraftIdentity& identity);
        ~LocalRecorder();

        const std::filesystem::path& SessionDirectory() const { return sessionDirectory_; }
        void AppendSample(const FlightSample& sample);
        void AppendEvent(const std::string& type, const std::string& severity, const std::string& message);
        void WriteSummary(bool engineShutdownConfirmed);

        static std::string ReadTextFile(const std::filesystem::path& path);
        static std::string JsonEscape(const std::string& value);

    private:
        static std::string NowIso8601();
        static std::string MakeSessionId();

        std::filesystem::path sessionDirectory_;
        std::ofstream samples_;
        std::ofstream events_;
        std::string startedAt_;
    };
}
