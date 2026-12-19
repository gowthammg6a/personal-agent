"""Read-only providers. No arbitrary URL fetches."""
from datetime import datetime
from html import unescape
import re

from fastapi import HTTPException
from backend.plugins.google import request
from backend.tools.catalog import IST


async def weather(db,city):
    results=await request(db,"GET","https://geocoding-api.open-meteo.com/v1/search",
                          params={"name":city,"count":1,"language":"en"})
    if not results.get("results"): raise HTTPException(404,"City unavailable. Try another spelling.")
    town=results["results"][0]
    data=await request(db,"GET","https://api.open-meteo.com/v1/forecast",params={
        "latitude":town["latitude"],"longitude":town["longitude"],"timezone":"auto",
        "current":"temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m",
        "daily":"temperature_2m_max,temperature_2m_min,precipitation_probability_max","forecast_days":5})
    current=data["current"]; daily=data["daily"]
    return {"place":", ".join(town[k] for k in ("name","admin1","country") if town.get(k)),
        "local_time":current["time"],"temperature_c":current["temperature_2m"],"feels_like_c":current["apparent_temperature"],
        "humidity_percent":current["relative_humidity_2m"],"wind_kmh":current["wind_speed_10m"],
        "forecast":[{"day":day,"high_c":daily["temperature_2m_max"][i],"low_c":daily["temperature_2m_min"][i],
                     "rain_percent":daily["precipitation_probability_max"][i]} for i,day in enumerate(daily["time"])],
        "source":"https://open-meteo.com/","retrieved":datetime.now(IST).isoformat(timespec="minutes")}


async def search(db,query):
    key=db.config.tavily_api_key.get_secret_value()
    if key:
        result=await request(db,"POST","https://api.tavily.com/search",headers={"Authorization":"Bearer "+key},
            json={"query":query,"max_results":5,"search_depth":"basic","include_answer":False})
        hits=[{"title":x["title"],"url":x["url"],"excerpt":x["content"][:1200]} for x in result["results"]
            if x["url"].startswith(("http://","https://"))]
    else:
        result=await request(db,"GET","https://en.wikipedia.org/w/api.php",
            params={"action":"query","list":"search","srsearch":query,"srlimit":5,"format":"json"},
            headers={"User-Agent":"PersonalAgent/1.0 (interactive student app, Wikimedia search)"})
        hits=[{"title":x["title"],"url":"https://en.wikipedia.org/?curid="+str(x["pageid"]),
               "excerpt":unescape(re.sub("<[^>]*>","",x["snippet"]))} for x in result["query"]["search"]]
    return {"provider":"Tavily" if key else "Wikipedia only","sources":hits,
            "retrieved":datetime.now(IST).isoformat(timespec="minutes")}
