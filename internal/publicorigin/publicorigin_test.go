package publicorigin

import "testing"

func TestNormalize(t *testing.T) {
	tests := []struct {
		raw        string
		normalized string
		host       string
	}{
		{raw: " https://taskai.example.com/ ", normalized: "https://taskai.example.com", host: "taskai.example.com"},
		{raw: "https://*.cpolar.cn", normalized: "https://*.cpolar.cn", host: "*.cpolar.cn"},
		{raw: "https://*.CPOLAR.CN/", normalized: "https://*.cpolar.cn", host: "*.cpolar.cn"},
		{raw: "https://*.cpolar.cn:8443", normalized: "https://*.cpolar.cn:8443", host: "*.cpolar.cn:8443"},
		{raw: "https://*.CPOLAR.*/", normalized: "https://*.cpolar.*", host: "*.cpolar.*"},
		{raw: "https://cpolar.*", normalized: "https://cpolar.*", host: "cpolar.*"},
	}
	for _, test := range tests {
		normalized, host, err := Normalize(test.raw)
		if err != nil {
			t.Fatalf("Normalize(%q) error = %v", test.raw, err)
		}
		if normalized != test.normalized || host != test.host {
			t.Fatalf("Normalize(%q) = (%q, %q)，期望 (%q, %q)", test.raw, normalized, host, test.normalized, test.host)
		}
	}
}

func TestNormalizeRejectsInvalidOrigins(t *testing.T) {
	for _, raw := range []string{
		"http://taskai.example.com",
		"https://taskai.example.com/path",
		"https://user:pass@taskai.example.com",
		"https://taskai.example.com?a=1",
		"https://*",
		"https://*.*",
		"https://*.cn",
		"https://foo*.cpolar.cn",
		"https://*.cpolar.*.",
		"https://*.cpolar.cn:99999",
	} {
		if _, _, err := Normalize(raw); err == nil {
			t.Fatalf("非法对外地址 %q 未返回错误", raw)
		}
	}
}

func TestMatchesHostWildcard(t *testing.T) {
	for _, host := range []string{
		"abc.cpolar.cn",
		"abc.def.cpolar.cn",
		"ABC.CPOLAR.CN",
		"abc.cpolar.cn:443",
	} {
		if !MatchesHost("*.cpolar.cn", host) {
			t.Fatalf("通配符应匹配 %q", host)
		}
	}
	for _, host := range []string{
		"cpolar.cn",
		"evilcpolar.cn",
		"abc.cpolar.cn.evil.com",
		"abc.cpolar.cn:8443",
		"abc.cpolar.cn.",
		"*.cpolar.cn",
		"",
	} {
		if MatchesHost("*.cpolar.cn", host) {
			t.Fatalf("通配符不应匹配 %q", host)
		}
	}
	if !MatchesHost("*.cpolar.cn:8443", "abc.cpolar.cn:8443") {
		t.Fatal("带端口通配符应匹配相同端口")
	}
	if MatchesHost("*.cpolar.cn:8443", "abc.cpolar.cn") {
		t.Fatal("带端口通配符不应匹配默认端口")
	}
	if !MatchesHost("taskai.example.com", "TASKAI.example.com") {
		t.Fatal("精确主机应不区分大小写匹配")
	}
	for _, host := range []string{
		"abc.cpolar.cn",
		"abc.cpolar.top",
		"a.b.cpolar.cn",
		"ABC.CPOLAR.CN",
	} {
		if !MatchesHost("*.cpolar.*", host) {
			t.Fatalf("前后通配符应匹配 %q", host)
		}
	}
	for _, host := range []string{
		"cpolar.cn",
		"abc.cpolar.co.uk",
		"abc.cpolar.evil.com",
		"evilcpolar.cn",
		"cpolar",
	} {
		if MatchesHost("*.cpolar.*", host) {
			t.Fatalf("前后通配符不应匹配 %q", host)
		}
	}
	if !MatchesHost("cpolar.*", "cpolar.cn") || MatchesHost("cpolar.*", "a.cpolar.cn") {
		t.Fatal("末尾通配符应只匹配单个顶级域名标签")
	}
	if !IsWildcard("https://*.cpolar.*") || IsWildcard("https://taskai.example.com") {
		t.Fatal("通配符地址识别不正确")
	}
}

func TestMatchesOriginWildcard(t *testing.T) {
	origin := "https://*.cpolar.cn"
	host := "*.cpolar.cn"
	for _, requestOrigin := range []string{
		"https://abc.cpolar.cn",
		"https://abc.def.cpolar.cn",
		"https://ABC.CPOLAR.CN",
	} {
		if !MatchesOrigin(origin, host, requestOrigin) {
			t.Fatalf("通配符应匹配 Origin %q", requestOrigin)
		}
	}
	for _, requestOrigin := range []string{
		"",
		"null",
		"http://abc.cpolar.cn",
		"https://cpolar.cn",
		"https://evil.example.com",
		"https://abc.cpolar.cn/path",
		"https://abc.cpolar.cn:8443",
	} {
		if MatchesOrigin(origin, host, requestOrigin) {
			t.Fatalf("通配符不应匹配 Origin %q", requestOrigin)
		}
	}
	if !MatchesOrigin("https://taskai.example.com", "taskai.example.com", "https://TASKAI.example.com") {
		t.Fatal("精确地址应不区分大小写匹配 Origin")
	}
	bothSidesOrigin := "https://*.cpolar.*"
	bothSidesHost := "*.cpolar.*"
	for _, requestOrigin := range []string{"https://abc.cpolar.cn", "https://abc.cpolar.top", "https://a.b.cpolar.cn"} {
		if !MatchesOrigin(bothSidesOrigin, bothSidesHost, requestOrigin) {
			t.Fatalf("前后通配符应匹配 Origin %q", requestOrigin)
		}
	}
	for _, requestOrigin := range []string{"https://cpolar.cn", "https://abc.cpolar.co.uk", "http://abc.cpolar.cn"} {
		if MatchesOrigin(bothSidesOrigin, bothSidesHost, requestOrigin) {
			t.Fatalf("前后通配符不应匹配 Origin %q", requestOrigin)
		}
	}
}
