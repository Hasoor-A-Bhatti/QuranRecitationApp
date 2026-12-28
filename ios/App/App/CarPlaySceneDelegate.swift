import CarPlay
import UIKit

private struct CarPlaySurah: Decodable {
    let number: Int
    let slug: String
    let name: String
    let arabicName: String
    let verseCount: Int
}

private struct CarPlayCatalog: Decodable {
    let albums: [CarPlaySurah]
}

class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
    private weak var interfaceController: CPInterfaceController?

    func templateApplicationScene(_ scene: CPTemplateApplicationScene,
                                  didConnect interfaceController: CPInterfaceController) {
        self.interfaceController = interfaceController
        let url = Bundle.main.bundleURL.appendingPathComponent("public/data/albums.json")
        let catalog = (try? JSONDecoder().decode(CarPlayCatalog.self, from: Data(contentsOf: url)))?
            .albums.sorted { $0.number < $1.number } ?? []
        let template = CPListTemplate(title: "Surahs", sections: [])
        showPage(catalog, startingAt: 0, in: template)
        interfaceController.setRootTemplate(template, animated: false, completion: nil)
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        self.interfaceController = nil
    }

    private func showPage(_ surahs: [CarPlaySurah], startingAt start: Int, in template: CPListTemplate) {
        let pageSize = max(1, min(22, CPListTemplate.maximumItemCount - 2))
        let end = min(start + pageSize, surahs.count)
        var items = surahs[start..<end].map { surah in
            let item = CPListItem(text: "\(surah.number). \(surah.name)",
                                  detailText: "\(surah.arabicName) · \(surah.verseCount) verses")
            item.handler = { [weak self] _, completion in
                self?.play(surah)
                completion()
            }
            return item
        }

        if surahs.isEmpty {
            let unavailable = CPListItem(text: "Surahs unavailable", detailText: "The recitation catalog could not be loaded.")
            unavailable.isEnabled = false
            items.append(unavailable)
        }

        for (title, offset) in [("Previous Surahs", start - pageSize), ("Next Surahs", end)] {
            guard offset >= 0, offset < surahs.count else { continue }
            let item = CPListItem(text: title, detailText: nil)
            item.accessoryType = .disclosureIndicator
            item.handler = { [weak self, weak template] _, completion in
                if let template {
                    self?.showPage(surahs, startingAt: offset, in: template)
                }
                completion()
            }
            items.append(item)
        }

        template.updateSections([CPListSection(items: items)])
    }

    private func play(_ surah: CarPlaySurah) {
        guard let controller = interfaceController else { return }
        guard CarPlayPlayer.shared.playSurah(slug: surah.slug) else {
            let close = CPAlertAction(title: "OK", style: .default) { _ in }
            let alert = CPAlertTemplate(titleVariants: ["This surah is unavailable"], actions: [close])
            controller.presentTemplate(alert, animated: true, completion: nil)
            return
        }

        if controller.topTemplate !== CPNowPlayingTemplate.shared {
            controller.pushTemplate(CPNowPlayingTemplate.shared, animated: true, completion: nil)
        }
    }
}
