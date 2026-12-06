// Enemy rows copied from RWARFF's live travel feed (war 53807, Unbroken Legion)
// at 2026-12-06 14:44 UTC. id|name|level|A=abroad,T=traveling|destination|returning|landing unix time
window.RWARFF_SNAPSHOT = { taken: '2026-12-06 14:44 UTC', enemy: 'Unbroken Legion', rows: `
2557555|1800notascam|85|A|China|0|0
3722785|AlephNull|71|A|United Arab Emirates|0|0
2311328|Blackster182|65|A|South Africa|0|0
701216|Ciprianis|99|A|United Arab Emirates|0|0
2104769|HerbanLegend|94|A|Switzerland|0|0
4396932|JUSTDAD|26|A|South Africa|0|0
3621734|Jenn0926|60|A|China|0|0
2703277|Sombraelmalo|40|A|United Arab Emirates|0|0
2264663|SupahMan24|61|A|United Arab Emirates|0|0
4270644|TheNatural|40|A|South Africa|0|0
2674402|Tulsa__King|52|A|United Arab Emirates|0|0
1417880|UnknownDevil|83|A|Switzerland|0|0
2643232|XxcaliberxX|80|A|Argentina|0|0
2912060|Zilo|69|A|Canada|0|0
3898336|ZzDizzy|54|A|United Arab Emirates|0|0
2561093|_Lucien_|50|A|Hawaii|0|0
1426561|sumset|96|A|Canada|0|0
3779878|--DrDeath|56|T|Argentina|1|1796574298
4535323|Babto|30|T|United Arab Emirates|0|1796577658
4484668|Birds-eye|20|T|South Africa|0|1796578678
4457411|Bombudd|26|T|United Kingdom|1|1796573218
3899290|Codeine|64|T|South Africa|0|1796578678
2201331|Coledat|35|T|Hawaii|1|1796572198
4326620|FreyaThorn|31|T|Japan|1|1796576698
4563462|H0STILE|16|T|Argentina|0|1796573518
4309776|Hop-sa|40|T|Argentina|0|1796573518
3893568|Jacksonic|46|T|China|0|1796576458
3107170|NeosEk|55|T|South Africa|1|1796578678
3475884|OD920|75|T|United Kingdom|0|1796573218
205080|Shibikku|97|T|Argentina|1|1796573518
4171510|Skandar-Graun|43|T|Japan|1|1796575798
4410406|TjuckNorris|30|T|South Africa|0|1796578678
2922819|UNDERWORLD_CPO|72|T|Switzerland|1|1796573818
4500112|Voxxy75|25|T|Japan|0|1796577118
2642486|Whack-A-Fluke88|62|T|South Africa|1|1796571958
3963745|Whack-A-Lolth|50|T|Argentina|1|1796573518
2678047|theizzyv|66|T|South Africa|1|1796578678
3237881|warrior1301|67|T|United Kingdom|0|1796574058
4564027|xIIKarmaIIx|16|T|Argentina|0|1796574448
4517991|xxSAINTxx|23|T|China|0|1796576458`.trim().split('\n').map((l) => { const p = l.split('|'); return { id: +p[0], name: p[1], level: +p[2], state: p[3], destination: p[4], returning: p[5] === '1', landing: +p[6] }; }) };
