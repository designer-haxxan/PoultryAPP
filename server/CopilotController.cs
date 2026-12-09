// Copilot proxy for the eposwala auth server (NexPOS_AUTH / MiniPosAuth).
// Copy this file into Controllers/, then add the DeepSeek key to the server's configuration (NOT to any repo):
//   appsettings.Production.json or an environment variable:  "DeepSeek": { "ApiKey": "..." }   /   DeepSeek__ApiKey=...
// Optional: DeepSeek:Model (default deepseek-chat), DeepSeek:BaseUrl (default https://api.deepseek.com).
// The app calls POST /api/copilot with its login token (in the JSON body as "token", or as a Bearer header). Only a valid, unexpired token may use it, and the model,
// token limits and request size are fixed here so a client cannot change them.
using System.Collections.Concurrent;
using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;
using Microsoft.IdentityModel.Tokens;

namespace MiniPosAuth.Controllers;

[ApiController]
[Route("api")]
public class CopilotController : ControllerBase
{
    private const int MaxBodyBytes = 1_500_000;
    private const int MaxCallsPerWindow = 80;          // each question may need several model calls
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(10);
    private static readonly ConcurrentDictionary<string, Queue<DateTime>> Calls = new();
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(90) };

    private readonly IConfiguration _config;
    private readonly ILogger<CopilotController> _log;

    public CopilotController(IConfiguration config, ILogger<CopilotController> log)
    {
        _config = config;
        _log = log;
    }

    [HttpPost("copilot")]
    public async Task<IActionResult> Copilot()
    {
        var apiKey = _config["DeepSeek:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey)) return StatusCode(503, new { error = "not_configured" });

        string body;
        using (var reader = new StreamReader(Request.Body, Encoding.UTF8))
        {
            var buffer = new char[MaxBodyBytes + 1];
            var read = await reader.ReadBlockAsync(buffer, 0, buffer.Length);
            if (read > MaxBodyBytes) return StatusCode(413, new { error = "too_large" });
            body = new string(buffer, 0, read);
        }

        JsonNode? input;
        try { input = JsonNode.Parse(body); } catch (JsonException) { return BadRequest(new { error = "bad_json" }); }

        // The app sends its login token in the body ("token"), because the server's CORS policy does not allow the
        // Authorization header. A Bearer header is accepted too.
        var header = Request.Headers.Authorization.ToString();
        var token = header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? header[7..].Trim() : (input?["token"] is JsonValue tv && tv.TryGetValue<string>(out var tk) ? tk : null);
        var user = ValidateUser(token);
        if (user is null) return Unauthorized(new { error = "unauthorized" });
        if (IsRateLimited(user)) return StatusCode(429, new { error = "too_many_requests" });

        if (input?["messages"] is not JsonArray messages || messages.Count == 0) return BadRequest(new { error = "missing_messages" });

        // Only these fields are forwarded; the client never chooses the model or the limits.
        var payload = new JsonObject
        {
            ["model"] = _config["DeepSeek:Model"] ?? "deepseek-chat",
            ["messages"] = messages.DeepClone(),
            ["temperature"] = Math.Min(input["temperature"] is JsonValue t1 && t1.TryGetValue<double>(out var temp) ? temp : 0.2, 0.7),
            ["max_tokens"] = Math.Min(input["max_tokens"] is JsonValue t2 && t2.TryGetValue<int>(out var mt) ? mt : 1600, 2500),
            ["stream"] = false,
        };
        if (input["tools"] is JsonArray tools && tools.Count > 0)
        {
            payload["tools"] = tools.DeepClone();
            payload["tool_choice"] = "auto";
        }

        var url = (_config["DeepSeek:BaseUrl"] ?? "https://api.deepseek.com").TrimEnd('/') + "/chat/completions";
        using var req = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

        try
        {
            using var res = await Http.SendAsync(req, HttpContext.RequestAborted);
            var text = await res.Content.ReadAsStringAsync(HttpContext.RequestAborted);
            if (!res.IsSuccessStatusCode)
            {
                _log.LogWarning("DeepSeek returned {Status}", (int)res.StatusCode);
                return StatusCode(502, new { error = "upstream_error", status = (int)res.StatusCode });
            }
            return Content(text, "application/json");
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            _log.LogWarning("DeepSeek unreachable: {Message}", ex.Message);
            return StatusCode(502, new { error = "upstream_unreachable" });
        }
    }

    // Same token the login endpoint issues (HS256, key = Jwt:Secret). Any signed-in, unexpired account may ask.
    private string? ValidateUser(string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return null;
        var secret = _config["Jwt:Secret"];
        if (string.IsNullOrEmpty(secret)) return null;
        var parameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secret)),
            ValidateIssuer = false,
            ValidateAudience = false,
            ValidateLifetime = true,
            RequireExpirationTime = true,
            ClockSkew = TimeSpan.FromMinutes(1),
        };
        try
        {
            var handler = new JwtSecurityTokenHandler { MapInboundClaims = false };
            var principal = handler.ValidateToken(token, parameters, out _);
            return principal.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
        }
        catch (Exception) { return null; }
    }

    private static bool IsRateLimited(string user)
    {
        var q = Calls.GetOrAdd(user, _ => new Queue<DateTime>());
        lock (q)
        {
            var now = DateTime.UtcNow;
            while (q.Count > 0 && now - q.Peek() > Window) q.Dequeue();
            if (q.Count >= MaxCallsPerWindow) return true;
            q.Enqueue(now);
            return false;
        }
    }
}
